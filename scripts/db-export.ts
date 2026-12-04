/**
 * 数据库导出脚本（public schema 数据 → INSERT SQL 文件）。
 *
 * 用途：换库/灾备演练前的数据备份。schema 由 drizzle 迁移管理（恢复前先
 * `bun run db:migrate`），本脚本只导出数据。
 *
 * 表序为 **public schema 外键拓扑序**（父表先于子表）：旧实现「users 最先 +
 * 其余字母序」让 `app_feedback` 排到 `devices` / `diagnostic_bundles` 之前，
 * 回导必然外键失败（P1-8）。
 *
 * 用法：
 *   bun --env-file=.env.local scripts/db-export.ts [输出路径]
 *   DATABASE_URL=postgres://… bun scripts/db-export.ts [输出路径]   # 环境变量优先
 *
 * 默认输出：`D:/GitHub/supabase-backup/backup-<日期>.sql`；连接串取环境变量
 * `DATABASE_URL`，缺失时回退 `.env.local`（灾备演练可指向临时库）。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import postgres from "postgres";

import { jsonArray, jsonObject } from "@/lib/json";

import { renderDumpSql, topologicalTableOrder, type TableDump } from "./lib/db-dump";
import { readBaseTables, readFkEdges } from "./lib/db-introspection";

/** 导出结果（供 CLI 打印与测试断言） */
export interface ExportResult {
  /** 写出的文件绝对路径 */
  readonly outPath: string;
  /** 涉及表数（含 0 行表） */
  readonly tables: number;
  /** 写出的 INSERT 语句数 */
  readonly inserts: number;
}

/**
 * 读连接串：环境变量优先，回退 `.env.local`。
 *
 * @returns `DATABASE_URL`
 */
export function readDatabaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL?.trim();
  if (fromEnv) return fromEnv;
  const envPath = resolve(import.meta.dir, "../.env.local");
  const match = /^DATABASE_URL=(.+)$/m.exec(readFileSync(envPath, "utf-8"));
  const url = match?.[1]?.trim();
  if (url === undefined || url === "") {
    throw new Error("DATABASE_URL 未配置：环境变量与 .env.local 均缺失");
  }
  return url;
}

/**
 * 读单表快照（列序 = `ordinal_position`，数组列取 `udt_name` 前缀 `_`）。
 *
 * @param sql - 已连接的 postgres 客户端
 * @param table - 表名
 * @returns 表快照
 */
async function dumpTable(sql: postgres.Sql, table: string): Promise<TableDump> {
  const columns = await sql`
    select column_name, udt_name from information_schema.columns
    where table_schema = 'public' and table_name = ${table}
    order by ordinal_position`;
  const rows = await sql`select * from ${sql(table)}`;
  return {
    table,
    columns: columns.map((column) => String(column.column_name)),
    arrayColumns: columns
      .filter((column) => String(column.udt_name).startsWith("_"))
      .map((column) => String(column.column_name)),
    rows: (jsonArray(rows) ?? []).map((row) => jsonObject(row) ?? {}),
  };
}

/**
 * 导出 public schema 全表数据。
 *
 * @param options - 连接串与输出路径
 * @returns 输出路径、表数与 INSERT 数
 */
export async function exportDatabase(options: {
  url: string;
  outPath: string;
}): Promise<ExportResult> {
  const sql = postgres(options.url, { max: 2, connect_timeout: 15 });
  try {
    const tableNames = await readBaseTables(sql);
    const order = topologicalTableOrder(tableNames, await readFkEdges(sql));

    const dumps: TableDump[] = [];
    for (const table of order) dumps.push(await dumpTable(sql, table));

    const content = renderDumpSql({ dumps, generatedAt: new Date().toISOString() });
    mkdirSync(dirname(options.outPath), { recursive: true });
    writeFileSync(options.outPath, content, "utf-8");
    return {
      outPath: options.outPath,
      tables: dumps.length,
      inserts: dumps.reduce((sum, dump) => sum + dump.rows.length, 0),
    };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/* CLI 入口：仅在直接执行脚本时运行（import 不触发） */
if (import.meta.main) {
  const outPath =
    process.argv[2] ??
    join("D:/GitHub/supabase-backup", `backup-${new Date().toISOString().slice(0, 10)}.sql`);
  try {
    const result = await exportDatabase({ url: readDatabaseUrl(), outPath });
    console.log(
      `✅ 导出完成：${result.outPath}（${result.inserts} 条 INSERT，${result.tables} 张表）`,
    );
  } catch (error) {
    console.error(`❌ 导出失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
