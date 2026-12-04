import { displayText } from "@/lib/text";
/**
 * 备份导出/导入的纯逻辑（`scripts/db-export.ts` / `scripts/db-import.ts` 共用）。
 *
 * 三件事：外键拓扑排序、INSERT 语句渲染、备份文件 → 执行计划。连接与事务边界
 * 留在脚本里（`sql.begin` 保证整单提交、失败整单回滚），本模块可脱离数据库单测。
 *
 * @remarks 背景（P1-8）：旧实现按「users 最先 + 其余字母序」导出，`app_feedback`
 * 排在其外键父表 `devices` / `diagnostic_bundles` 之前，回导必然外键失败；旧导入
 * 丢弃备份里的 `BEGIN/COMMIT` 逐条自动提交，失败后留下半程数据。现导出按真外键
 * 拓扑序，导入在单事务内按目标库外键重排（旧备份也能正确回导）。
 */

/** 外键边：`child`.`某列` → `parent`.`主键` */
export interface FkEdge {
  readonly child: string;
  readonly parent: string;
}

/** 单表数据快照（列序即导出列序） */
export interface TableDump {
  /** 表名（snake_case） */
  readonly table: string;
  /** 导出列（`ordinal_position` 序） */
  readonly columns: readonly string[];
  /** 需按 PG 数组字面量编码的列（`udt_name` 以 `_` 开头） */
  readonly arrayColumns: readonly string[];
  /** 行数据（键为列名） */
  readonly rows: readonly Readonly<Record<string, unknown>>[];
}

/** 备份文件解析后的执行计划 */
export interface ImportPlan {
  /** 全部 INSERT 语句（父表在前，表内保持备份文件行序） */
  readonly statements: readonly string[];
  /** 实际写入的表（拓扑序） */
  readonly tables: readonly string[];
  /** 备份中出现、目标库却没有的表（调用方应视为致命错误） */
  readonly missingTables: readonly string[];
  /** 形如 INSERT 却解析不出表名的语句（非本工具产物） */
  readonly unparsed: readonly string[];
}

const INSERT_PREFIX = "INSERT INTO ";
const INSERT_TABLE_PATTERN = /^INSERT INTO "([^"]+)"/;

/**
 * 表拓扑序：父表先于子表。
 *
 * 每轮取「父表已全部就位」的表名最小者，保证同一外键图每次导出顺序一致
 * （可 diff、可复现）。自引用外键（如 `organizations.parent_id`）不参与排序，
 * 由行序处理；互引环无法拓扑时按表名补齐，交由事务内重试兜底。
 *
 * @param tables - 表名集合（去重）
 * @param edges - 外键边（可含集合外的表，自动忽略）
 * @returns 拓扑序表名数组（长度与 `tables` 相同）
 */
export function topologicalTableOrder(
  tables: readonly string[],
  edges: readonly FkEdge[],
): string[] {
  const present = new Set(tables);
  const parentsOf = new Map<string, Set<string>>(tables.map((table) => [table, new Set<string>()]));
  for (const edge of edges) {
    if (edge.child === edge.parent) continue;
    if (!present.has(edge.child) || !present.has(edge.parent)) continue;
    parentsOf.get(edge.child)?.add(edge.parent);
  }

  const placed = new Set<string>();
  const order: string[] = [];
  while (order.length < tables.length) {
    const ready = tables
      .filter(
        (table) =>
          !placed.has(table) &&
          [...(parentsOf.get(table) ?? [])].every((parent) => placed.has(parent)),
      )
      .toSorted();
    const next = ready[0];
    if (next === undefined) {
      // 环：剩余表按名字补齐（父表优先已尽力），行级重试 + 延迟约束兜底
      order.push(...tables.filter((table) => !placed.has(table)).toSorted());
      break;
    }
    order.push(next);
    placed.add(next);
  }
  return order;
}

/**
 * SQL 标识符加引号（双引号转义）。
 *
 * @param name - 列名或表名
 * @returns 可直接拼进 SQL 的标识符
 */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * 标量字面量转义（字符串/数字/布尔/日期/JSON）。
 *
 * @param value - 单元格值
 * @returns SQL 字面量
 */
export function escapeValue(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? displayText(value) : "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  // 日期与 jsonb/对象统一走文本字面量：单引号翻倍后包进 SQL 字符串。
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "object"
        ? JSON.stringify(value)
        : displayText(value);
  return `'${text.replace(/'/g, "''")}'`;
}

/**
 * PG 数组元素字面量（引号包裹 + 反斜杠/引号转义，最安全形式）。
 *
 * @param value - 数组元素
 * @returns 数组字面量中的单个元素
 */
function escapeArrayElement(value: unknown): string {
  return `"${displayText(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * 数组列 → PG 数组字面量 `{a,b}`；非数组走标量转义。
 *
 * @param value - 单元格值
 * @returns SQL 字面量
 */
export function escapeArray(value: unknown): string {
  if (!Array.isArray(value)) return escapeValue(value);
  return `'{${value.map(escapeArrayElement).join(",")}}'`;
}

/**
 * 单行 INSERT 语句。
 *
 * @param dump - 表快照（提供表名、列序与数组列）
 * @param row - 行数据
 * @returns 一条以分号结尾的 INSERT
 */
export function renderInsert(dump: TableDump, row: Readonly<Record<string, unknown>>): string {
  // 数组列判定用 Set：逐行渲染时避免「列数 × 数组列数」的重复线性扫描
  const arrayColumns = new Set(dump.arrayColumns);
  const values = dump.columns.map((column) =>
    arrayColumns.has(column) ? escapeArray(row[column]) : escapeValue(row[column]),
  );
  return `${INSERT_PREFIX}${quoteIdent(dump.table)} (${dump.columns
    .map(quoteIdent)
    .join(", ")}) VALUES (${values.join(", ")});`;
}

/**
 * 整份备份文件文本。
 *
 * @param input - 按拓扑序排列的表快照与生成时间
 * @returns 带 `BEGIN/COMMIT` 的 SQL 文本（末尾换行）
 */
export function renderDumpSql(input: { dumps: readonly TableDump[]; generatedAt: string }): string {
  const lines = [
    "-- open-template-base public schema data backup",
    `-- generated: ${input.generatedAt}`,
    "-- restore: bun scripts/db-import.ts <file> <DATABASE_URL>",
    "-- 表序 = public schema 外键拓扑序（父表先于子表）；导入脚本按目标库外键复核",
    "BEGIN;",
  ];
  for (const dump of input.dumps) {
    if (dump.rows.length === 0) {
      lines.push(`-- ${dump.table}: 0 rows`);
      continue;
    }
    lines.push(`-- ${dump.table}: ${dump.rows.length} rows`);
    for (const row of dump.rows) lines.push(renderInsert(dump, row));
  }
  lines.push("COMMIT;");
  return `${lines.join("\n")}\n`;
}

/**
 * 备份文件 → 执行计划（按目标库外键拓扑序分组，父表在前）。
 *
 * 表内行序保持备份原序（自引用外键如 `organizations.parent_id` 依赖它）。
 *
 * @param backup - 备份文件全文
 * @param tableOrder - 目标库的表拓扑序（`topologicalTableOrder` 的结果）
 * @returns INSERT 语句、涉及表、缺失表与不可解析语句
 */
export function planImport(backup: string, tableOrder: readonly string[]): ImportPlan {
  const byTable = new Map<string, string[]>();
  const unparsed: string[] = [];
  for (const rawLine of backup.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith(INSERT_PREFIX)) continue;
    const table = INSERT_TABLE_PATTERN.exec(line)?.[1];
    if (table === undefined) {
      unparsed.push(line);
      continue;
    }
    const bucket = byTable.get(table);
    if (bucket === undefined) byTable.set(table, [line]);
    else bucket.push(line);
  }

  const orderedTables = tableOrder.filter((table) => byTable.has(table));
  const orderedSet = new Set(orderedTables);
  const unknownTables = [...byTable.keys()].filter((table) => !orderedSet.has(table)).toSorted();
  const tables = [...orderedTables, ...unknownTables];
  return {
    statements: tables.flatMap((table) => byTable.get(table) ?? []),
    tables,
    missingTables: unknownTables,
    unparsed,
  };
}
