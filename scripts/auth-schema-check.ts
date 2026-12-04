/**
 * 官方 schema 期望 vs 仓库 drizzle schema 差异清单（W6 / 00-summary §6.6 DoD-4 支撑）。
 *
 * 期望侧数据源与官方 CLI（npm 包名 `auth`；`@better-auth/cli` 已废弃停更 1.4.x）
 * generate/check schema 完全同源：
 * `getAuthTables(options)`（@better-auth/core/db）读取 src/lib/auth/cli.ts 的
 * options（核心表 + user.additionalFields + buildAuthPlugins 的插件表声明）。
 * 实际侧为仓库 drizzle 表（getTableConfig 的列/索引形状）。
 * 交叉实证：`bun x auth@latest check schema --config src/lib/auth/cli.ts`
 * 与 `bun x auth@latest generate --adapter drizzle --dialect postgresql` 均已本地通过。
 *
 * 用法（无需数据库连接；env 有 cli.ts 占位 fallback）：
 *   bun run scripts/auth-schema-check.ts            # 人类可读清单;error 级发现 → exit 1
 *   bun run scripts/auth-schema-check.ts --json     # JSON 输出（CI 汇总用）
 *
 * 严重度口径：
 * - error：官方 required 列缺失 / 表未注册 / notNull 或类型不符 / 期望索引缺失
 * - warn ：官方可选但仓库 NOT NULL 且无默认值（官方省略写入会失败）
 * - info ：仓库业务扩展列（官方不声明，允许存在，如 must_change_password、externalRole）
 *
 * @remarks
 * schema-diff（better-auth 运行时 validateSchema）只看列、不看索引；本脚本补索引维度，
 * 并把 `auth generate` 的人工比对固化为可进 CI 的清单。插件 options 改动（如
 * additionalFields.fieldName 漂移）会在这里第一时间暴露。
 */
import type { BetterAuthDBSchema, DBFieldAttribute } from "@better-auth/core/db";
import { getAuthTables } from "@better-auth/core/db";
import { getTableConfig, PgColumn, type PgTable } from "drizzle-orm/pg-core";

import { cliAdapterSchema, cliAuthOptions } from "@/lib/auth/cli";
import { asRecord } from "@/lib/json";
import { displayText } from "@/lib/text";

/** 单条差异发现 */
export interface SchemaFinding {
  model: string;
  kind:
    | "missing-table"
    | "missing-column"
    | "notnull-mismatch"
    | "notnull-no-default"
    | "type-mismatch"
    | "missing-index"
    | "extra-column";
  severity: "error" | "warn" | "info";
  detail: string;
}

/**
 * 有意的业务偏差白名单：命中的 error/warn 降级为 info（保留可见性、不阻塞门禁）。
 * 每条必须有审计/设计出处，禁止用来掩盖真实漂移。
 */
export interface SchemaWaiver {
  model: string;
  kind: SchemaFinding["kind"];
  /** 出现在 detail 中的定位子串（列名等） */
  match: string;
  reason: string;
}

export const KNOWN_DEVIATIONS: readonly SchemaWaiver[] = [
  {
    model: "user",
    kind: "notnull-mismatch",
    match: '"email"',
    reason:
      "Casdoor OIDC 联邦登录可无邮箱——email 可空是有意业务偏差（src/db/schema/users.ts 头部契约注记；审计 A-58 亦未要求收紧）",
  },
];

type DrizzleTableMap = Record<string, PgTable>;

/** 官方字段 → 逻辑 DB 字段名（与 adapter getFieldName 同规则：fieldName 优先） */
function dbFieldName(key: string, attr: DBFieldAttribute): string {
  return attr.fieldName ?? key;
}

/** drizzle 列的 SQL 物理名（属性键解析失败返回 null） */
function sqlColumnOf(table: PgTable, propKey: string): PgColumn | undefined {
  const candidate = asRecord(table)[propKey];
  return candidate instanceof PgColumn ? candidate : undefined;
}

/** 官方 type → 允许的 drizzle getSQLType 集合（未知官方类型不判错） */
const SQL_TYPES_BY_OFFICIAL_TYPE: Record<string, string[]> = {
  string: ["text", "character varying", "char", "character"],
  number: ["integer", "bigint", "smallint", "numeric", "double precision", "real"],
  date: ["timestamp with time zone", "timestamp without time zone", "date"],
  boolean: ["boolean"],
  "string[]": ["ARRAY", "text[]", "character varying[]"],
};

/** 索引签名：列 SQL 名集合（顺序无关）+ unique 标记 */
function indexSignature(columns: readonly string[], unique: boolean): string {
  return `${[...columns].toSorted().join("+")}${unique ? ":u" : ""}`;
}

/**
 * 纯函数：diff 官方期望 schema 与 drizzle 表映射（可单测，无 IO）。
 *
 * @param expected getAuthTables 产出的 BetterAuthDBSchema
 * @param tablesByModel 模型键 → drizzle 表（cli.ts 的 adapter schema map）
 * @returns 差异清单
 */
export function diffAuthSchema(
  expected: BetterAuthDBSchema,
  tablesByModel: DrizzleTableMap,
): SchemaFinding[] {
  const findings: SchemaFinding[] = [];

  for (const modelKey of Object.keys(tablesByModel)) {
    if (!(modelKey in expected)) {
      findings.push({
        model: modelKey,
        kind: "extra-column",
        severity: "info",
        detail: `表 "${modelKey}" 已注册进 adapter 但官方 schema 无此模型（检查插件是否移除）`,
      });
    }
  }

  for (const [modelKey, spec] of Object.entries(expected)) {
    const table = tablesByModel[modelKey];
    if (!table) {
      findings.push({
        model: modelKey,
        kind: "missing-table",
        severity: "error",
        detail: `官方模型 "${modelKey}" 未注册进 drizzle adapter schema map（better-auth 启动即抛 model not found）`,
      });
      continue;
    }

    const config = getTableConfig(table);
    const matchedColumns = new Set<string>();

    for (const [fieldKey, attr] of Object.entries(spec.fields)) {
      const dbField = dbFieldName(fieldKey, attr);
      const column = sqlColumnOf(table, dbField);
      if (!column) {
        findings.push({
          model: modelKey,
          kind: "missing-column",
          severity: "error",
          detail: `官方字段 "${fieldKey}"（DB 字段名 "${dbField}"）解析不到 drizzle 列——表对象只暴露 JS 属性键；additionalFields 声明蛇形 fieldName（如 parent_id）会命中此处（A-16 类缺陷）`,
        });
        continue;
      }
      matchedColumns.add(column.name);

      if (attr.required && !column.notNull) {
        findings.push({
          model: modelKey,
          kind: "notnull-mismatch",
          severity: "error",
          detail: `列 "${column.name}" 官方 required=true 但仓库可空（A-59 类缺陷）`,
        });
      }
      if (
        !attr.required &&
        column.notNull &&
        attr.defaultValue === undefined &&
        !column.hasDefault
      ) {
        findings.push({
          model: modelKey,
          kind: "notnull-no-default",
          severity: "warn",
          detail: `列 "${column.name}" 官方可选但仓库 NOT NULL 且无官方默认值也无 DB 默认——官方省略写入将报错`,
        });
      }
      const allowed =
        typeof attr.type === "string" ? SQL_TYPES_BY_OFFICIAL_TYPE[attr.type] : undefined;
      if (allowed && !allowed.includes(column.getSQLType())) {
        findings.push({
          model: modelKey,
          kind: "type-mismatch",
          severity: "error",
          detail: `列 "${displayText(column.name)}" 官方 type:"${displayText(attr.type)}"，drizzle SQL 类型为 "${displayText(column.getSQLType())}"（A-56 类：jsonb/text 双态漂移）`,
        });
      }
    }

    for (const column of config.columns) {
      // 1.7.14 get-tables 的 fields 不含主键 id（adapter 经 idField 单独处理），
      // 官方 schema-diff 亦不将 id 视为多余列——本脚本同口径
      if (column.name === "id") continue;
      if (!matchedColumns.has(column.name)) {
        findings.push({
          model: modelKey,
          kind: "extra-column",
          severity: "info",
          detail: `列 "${column.name}" 为仓库业务扩展（官方不声明）`,
        });
      }
    }

    // 期望索引：字段级 index:true（单列）+ 字段级 unique:true + 表级 indexes（复合），
    // 均经 fieldName 解析为 SQL 列名
    const expectedIndexes: Array<{ columns: string[]; unique: boolean }> = [];
    for (const [fieldKey, attr] of Object.entries(spec.fields)) {
      const column = sqlColumnOf(table, dbFieldName(fieldKey, attr));
      if (!column) continue;
      if (attr.index === true) expectedIndexes.push({ columns: [column.name], unique: false });
      if (attr.unique === true) expectedIndexes.push({ columns: [column.name], unique: true });
    }
    for (const entry of spec.indexes ?? []) {
      const columns = entry.fields
        .map((f) => {
          const attr = spec.fields[f];
          const column = attr ? sqlColumnOf(table, dbFieldName(f, attr)) : undefined;
          return column?.name;
        })
        .filter((name): name is string => typeof name === "string");
      if (columns.length === entry.fields.length) {
        expectedIndexes.push({ columns, unique: entry.unique === true });
      }
    }

    const actualIndexSignatures = new Set(
      config.indexes.map((entry) =>
        indexSignature(
          entry.config.columns.map((column) =>
            typeof column === "string"
              ? column
              : column && typeof column === "object" && "name" in column
                ? typeof column.name === "string"
                  ? column.name
                  : ""
                : "",
          ),
          entry.config.unique,
        ),
      ),
    );
    // 列级 .unique() 与表级 unique 约束同样满足官方 unique/index 期望（等价物，非缺失）
    for (const column of config.columns) {
      if (column.isUnique) actualIndexSignatures.add(indexSignature([column.name], true));
    }
    for (const constraint of config.uniqueConstraints) {
      const names = Object.values(constraint.columns)
        .flat()
        .map((column) =>
          column && typeof column === "object" && "name" in column ? column.name : "",
        )
        .filter((name) => name.length > 0);
      if (names.length > 0) actualIndexSignatures.add(indexSignature(names, true));
    }
    for (const wanted of expectedIndexes) {
      const uniqueFirst = indexSignature(wanted.columns, wanted.unique);
      // 非唯一期望：同列集合的 UNIQUE 索引/唯一约束覆盖查询语义（更强），视为满足
      const strongerUnique = indexSignature(wanted.columns, true);
      if (
        !actualIndexSignatures.has(uniqueFirst) &&
        !(!(wanted.unique ?? true) && actualIndexSignatures.has(strongerUnique))
      ) {
        findings.push({
          model: modelKey,
          kind: "missing-index",
          severity: "error",
          detail: `期望索引 (${wanted.columns.join(", ")})${wanted.unique ? " UNIQUE" : ""} 缺失——schema-diff(validateSchema) 不校验索引，需本脚本兜底（A-16 verifications.identifier 类）`,
        });
      }
    }
  }

  for (const finding of findings) {
    const waiver = KNOWN_DEVIATIONS.find(
      (entry) =>
        entry.model === finding.model &&
        entry.kind === finding.kind &&
        finding.detail.includes(entry.match) &&
        finding.severity !== "info",
    );
    if (waiver) {
      finding.severity = "info";
      finding.detail = `[waived] ${waiver.reason}｜原发现：${finding.detail}`;
    }
  }

  return findings;
}

/** CLI 主入口 */
export function main(): number {
  const json = process.argv.slice(2).includes("--json");
  const expected = getAuthTables(cliAuthOptions);
  const findings = diffAuthSchema(expected, cliAdapterSchema);
  const errors = findings.filter((f) => f.severity === "error");
  const warns = findings.filter((f) => f.severity === "warn");
  const infos = findings.filter((f) => f.severity === "info");

  if (json) {
    console.log(JSON.stringify({ errors, warns, infos }, null, 2));
  } else {
    const section = (title: string, list: SchemaFinding[]) => {
      console.log(`\n[${title}] ${list.length}`);
      for (const f of list) console.log(`  ${f.model}: ${f.detail}`);
    };
    section("ERROR", errors);
    section("WARN", warns);
    section("INFO（业务扩展列，预期内）", infos);
    console.log(
      `\n合计 error=${errors.length} warn=${warns.length} info=${infos.length}；` +
        (errors.length > 0
          ? "存在官方 schema 漂移，禁止合并"
          : "官方期望与仓库 schema 一致（列/索引维度）"),
    );
  }
  return errors.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = main();
}
