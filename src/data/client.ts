/**
 * 数据库执行体（Drizzle 实例与事务同构）。
 *
 * 业务函数接受 `DbClient`，即可在**事务内**（幂等键表 + 业务写同事务）
 * 与事务外复用同一段代码；`resolveClient` 收口 `client ?? db` 的默认值。
 */
import { db } from "@/db";

/**
 * 可执行读写的最小客户端（`db` 或其事务）。
 */
export type DbClient = Pick<typeof db, "select" | "insert" | "update" | "delete" | "execute">;

/**
 * 取调用方事务，缺省回落到连接池实例。
 *
 * @param client - 外部事务（可省略）
 * @returns 用于本次读写的执行体
 */
export function resolveClient(client?: DbClient): DbClient {
  return client ?? db;
}
