/**
 * 门禁：必须分区的表不得建成普通表。
 *
 * 背景（架构审查 A-项 / `tasks/plan.md` P0-09）：`stats_bucket_daily`、`notifications`、
 * `audit_events`、`idempotency_keys`、`rate_limit_slow` 都是按时间增长的表，建成普通表
 * 后几个月就要在线 `VACUUM FULL`/改表 —— 代价远高于一开始就 `PARTITION BY RANGE`。
 * 迁移一旦合入生产即不可逆（I-项），所以必须在 `db:generate` 之后拦。
 *
 * 用法：
 * ```
 * bun run check:partitions            # 扫 drizzle/*.sql
 * bun run check:partitions -- <dir>   # 扫指定目录（fixture 测试用）
 * ```
 */

import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

/** 必须按时间分区的表 → 分区键列名（错误信息按 `RANGE (<列名>)` 呈现） */
const PARTITIONED_TABLES: Readonly<Record<string, string>> = {
  stats_bucket_daily: "day",
  // 既有 `notifications`（better-auth 站内信）是存量普通表，重分区属破坏性迁移，
  // 不在本门禁范围；APP 通知走新表 `app_notifications`（同样按 created_at 分区）。
  app_notifications: "created_at",
  audit_events: "created_at",
  idempotency_keys: "created_at",
  rate_limit_slow: "window_start",
};

const REPO_ROOT = resolve(import.meta.dir, "..");
const targetDir = resolve(REPO_ROOT, process.argv[2] ?? "drizzle");

/** 语句级切分：`;` 结束，忽略 `--` 行注释中的分号 */
function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((chunk) =>
      chunk
        .split(/\r?\n/)
        .filter((line) => !line.trimStart().startsWith("--"))
        .join("\n"),
    )
    .filter((chunk) => chunk.trim() !== "");
}

const problems: string[] = [];
const files = (await readdir(targetDir)).filter((name) => name.endsWith(".sql")).toSorted();
const seen = new Set<string>();

for (const file of files) {
  const sql = await Bun.file(join(targetDir, file)).text();
  for (const statement of splitStatements(sql)) {
    const match = /CREATE TABLE(?: IF NOT EXISTS)?\s+"?([a-z0-9_]+)"?/i.exec(statement);
    if (!match) continue;
    const table = match[1] ?? "";
    const spec = PARTITIONED_TABLES[table];
    if (!spec) continue;
    seen.add(table);
    if (!/PARTITION\s+BY\s+RANGE/i.test(statement)) {
      problems.push(`${file}: 表 ${table} 缺 PARTITION BY RANGE（要求 RANGE (${spec})）`);
      continue;
    }
    const key = new RegExp(`PARTITION\\s+BY\\s+RANGE\\s*\\(\\s*"?${spec}"?\\s*\\)`, "i");
    if (!key.test(statement)) {
      problems.push(`${file}: 表 ${table} 分区键不符合要求（要求 RANGE (${spec})）`);
    }
  }
}

if (problems.length > 0) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  console.error(`\n❌ 分区门禁未通过（${problems.length} 处）`);
  process.exit(1);
}

const missing = Object.keys(PARTITIONED_TABLES).filter((table) => !seen.has(table));
console.log(
  `✓ 分区门禁通过（已建 ${seen.size}/${Object.keys(PARTITIONED_TABLES).length} 张目标表）`,
);
if (missing.length > 0) console.log(`  · 尚未建表：${missing.join(", ")}`);
