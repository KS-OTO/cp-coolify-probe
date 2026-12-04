/**
 * 数据库导入脚本（执行 `scripts/db-export.ts` 生成的 INSERT SQL 文件）。
 *
 * 用法：
 *   bun scripts/db-import.ts <备份文件> <目标 DATABASE_URL>
 *
 * 目标库 schema 由 `bun run db:migrate` 先行建立（drizzle 迁移）；本脚本只搬数据。
 *
 * @remarks 与旧实现（逐条自动提交）的关键差异（P1-8）：
 * - **单事务**：`sql.begin` 包住「清空 + 全部 INSERT」，任一句失败整单回滚，
 *   目标库零残留（旧实现会在 users 之后留半程数据）。
 * - **按目标库外键重排**：不用备份文件里的表序，而用目标库 `pg_constraint` 的
 *   外键拓扑序（父表先），旧备份也能正确回导。
 * - **延迟约束**：外键全部可延迟时才 `SET CONSTRAINTS ALL DEFERRED`；drizzle 外键
 *   默认 `NOT DEFERRABLE`，此时靠顺序 + 行级重试（自引用/互引外键）。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import postgres from "postgres";

import { planImport, topologicalTableOrder, type ImportPlan } from "./lib/db-dump";
import { foreignKeysAllDeferrable, readBaseTables, readFkEdges } from "./lib/db-introspection";
import { restorePlan } from "./lib/db-restore";

/** 导入结果（供 CLI 打印与测试断言） */
export interface ImportResult {
  /** 成功写入的 INSERT 语句数 */
  readonly inserted: number;
  /** 涉及表数 */
  readonly tables: number;
  /** 是否启用了延迟约束（外键全部可延迟） */
  readonly deferred: boolean;
}

/**
 * 解析 CLI 参数。
 *
 * @param argv - `process.argv.slice(2)`
 * @returns 备份文件绝对路径与目标连接串
 */
export function parseImportArgs(argv: readonly string[]): { file: string; url: string } {
  const fileArg = argv[0];
  const url = argv[1];
  if (fileArg === undefined || url === undefined) {
    throw new Error("用法：bun scripts/db-import.ts <备份文件> <目标 DATABASE_URL>");
  }
  return { file: resolve(fileArg), url };
}

/**
 * 备份与目标库 schema 的兼容性校验（fail-closed：宁可中止也不写半份数据）。
 *
 * @param plan - `planImport` 的结果
 */
function assertPlanRestorable(plan: ImportPlan): void {
  if (plan.unparsed.length > 0) {
    const first = plan.unparsed[0] ?? "";
    throw new Error(
      `备份含 ${plan.unparsed.length} 条无法解析表名的 INSERT（首条：${first.slice(0, 200)}）`,
    );
  }
  if (plan.missingTables.length > 0) {
    throw new Error(
      `备份包含目标库不存在的表：${plan.missingTables.join(", ")}——先执行 bun run db:migrate`,
    );
  }
}

/**
 * 把备份文件导入目标库（单事务，失败整体回滚）。
 *
 * @param options - 备份文件路径与目标连接串
 * @returns 写入语句数、表数与是否启用延迟约束
 */
export async function importDatabase(options: {
  file: string;
  url: string;
}): Promise<ImportResult> {
  const backup = readFileSync(options.file, "utf-8");
  const sql = postgres(options.url, { max: 2, connect_timeout: 20 });
  try {
    const tableOrder = topologicalTableOrder(await readBaseTables(sql), await readFkEdges(sql));
    const plan = planImport(backup, tableOrder);
    assertPlanRestorable(plan);
    const deferred = await foreignKeysAllDeferrable(sql);
    const restored = await sql.begin(async (tx) => {
      if (deferred) await tx.unsafe("SET CONSTRAINTS ALL DEFERRED");
      return restorePlan({ unsafe: (query) => tx.unsafe(query) }, plan);
    });
    return { ...restored, deferred };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/* CLI 入口：仅在直接执行脚本时运行（import 不触发） */
if (import.meta.main) {
  try {
    const { file, url } = parseImportArgs(process.argv.slice(2));
    const result = await importDatabase({ file, url });
    console.log(
      `✅ 导入完成：${result.inserted} 条 INSERT（${result.tables} 张表）` +
        (result.deferred ? "，外键延迟到提交时校验" : ""),
    );
  } catch (error) {
    console.error(
      `❌ 导入失败（事务已回滚，目标库零残留）：${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
