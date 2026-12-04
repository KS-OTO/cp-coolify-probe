/**
 * public schema 结构自省（`scripts/db-export.ts` / `scripts/db-import.ts` 共用）。
 *
 * 导出用「表清单 + 外键边」定拓扑序；导入用同一份信息按**目标库**的实际外键
 * 重排（旧备份也能正确回导），并用「是否全为可延迟外键」决定要不要
 * `SET CONSTRAINTS ALL DEFERRED`。
 */
import type { Sql } from "postgres";

import type { FkEdge } from "./db-dump";

/**
 * 读 public schema 需要搬数据的表。
 *
 * 只取「普通表 + 分区父表」，**排除分区子表**（`relispartition`）：父表已包含
 * 全部行，再导子表会让每行落库两次（真实事故：`app_notifications_202611_pkey`
 * 重复键），且回导进父表本就会按分区键重新路由。
 *
 * @param sql - 已连接的 postgres 客户端
 * @returns 表名数组（顺序由查询决定，排序交给 `topologicalTableOrder`）
 */
export async function readBaseTables(sql: Sql): Promise<string[]> {
  const rows = await sql`
    select c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relispartition
    order by c.relname`;
  return rows.map((row) => String(row.table_name));
}

/**
 * 读 public schema 的外键边（复合外键按约束去重）。
 *
 * @param sql - 已连接的 postgres 客户端
 * @returns 去重后的外键边
 */
export async function readFkEdges(sql: Sql): Promise<FkEdge[]> {
  const rows = await sql`
    select distinct tc.table_name as child, ccu.table_name as parent
    from information_schema.table_constraints tc
    join information_schema.constraint_column_usage ccu
      on ccu.constraint_name = tc.constraint_name
     and ccu.constraint_schema = tc.constraint_schema
    where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public'`;
  return rows.map((row) => ({ child: String(row.child), parent: String(row.parent) }));
}

/**
 * 外键是否全部可延迟（drizzle 默认 `NOT DEFERRABLE`，故通常为 false）。
 *
 * @param sql - 已连接的 postgres 客户端
 * @returns 存在任一 `NOT DEFERRABLE` 外键则为 false
 */
export async function foreignKeysAllDeferrable(sql: Sql): Promise<boolean> {
  const [row] = await sql`
    select count(*) filter (where not condeferrable) as blocking
    from pg_constraint where contype = 'f'`;
  return Number(row?.blocking ?? 0) === 0;
}
