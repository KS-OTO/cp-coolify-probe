/**
 * Drizzle 数据库客户端
 *
 * - 通过 postgres-js 驱动连接 PostgreSQL
 * - 启用连接池（生产环境推荐 10-20 连接）
 * - 顶部 `import "server-only"` 确保仅服务端可引用
 *
 * @remarks
 * - 必须在 `.env.local` 中配置 `DATABASE_URL`（postgres://user:pwd@host:port/db）
 * - 生产环境建议通过 PgBouncer 等外部连接池管理连接上限
 * - `db` 单例由模块作用域持有，避免每次调用都重新建立连接
 */
import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

import type { Logger } from "drizzle-orm/logger";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "@/db/schema";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set. Check your .env.local file.");
}

/**
 * postgres-js 客户端实例（连接池）
 *
 * - `max=10`：最大连接数（项目起步规模）
 * - `idle_timeout=20`：空闲连接 20s 后释放
 * - `prepare=false`：禁用预处理语句，兼容 PgBouncer Transaction 模式
 * - `max_lifetime=300`：连接 5 分钟主动轮换——跨境链路（Supabase pooler）上的
 *   半开连接会被中间设备 RST（ECONNRESET），长寿命连接到期前主动重建
 * - `keep_alive`：TCP 保活探测，尽早发现死链
 * - `connection.statement_timeout=30s`：D7 的硬超时边界；oRPC Timeout 插件只
 *   中止 signal，无法中断 PostgreSQL 服务端执行，慢查询必须由数据库侧终止。
 */
const queryClient = postgres(databaseUrl, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 10,
  prepare: false,
  max_lifetime: 300,
  keep_alive: 30,
  connection: { statement_timeout: 30_000 },
  debug: process.env.NODE_ENV === "development" ? () => {} : false,
});

/**
 * Drizzle dev 日志器（SQL 打印 + 敏感参数打码，SEC-3）
 */
import { redactSensitiveParams } from "@/lib/utils/sql-redact";

/**
 * 开发环境日志器：打印 SQL，凭据类绑定参数以 `[REDACTED]` 落日志（SEC-3）。
 *
 * @remarks
 * 以对象字面量实现（本仓风格：函数式模式，避免使用类），实现 drizzle `Logger` 契约。
 */
const redactedDrizzleLogger: Logger = {
  /** 记录查询日志 */
  logQuery(query: string, params: unknown[]): void {
    console.log("query:", query, "-- params:", redactSensitiveParams(query, params));
  },
};

/**
 * Drizzle ORM 客户端实例
 *
 * - 暴露 `db.select() / db.insert() / db.update() / db.delete()` 等类型安全 API
 * - 注入 `schema` 后 `db.query.users.findMany()` 可获得完整关系推断
 * - dev 模式使用自定义 logger：打印 SQL 但敏感列参数打码
 */
export const db = drizzle(queryClient, {
  schema,
  logger: process.env.NODE_ENV === "development" ? redactedDrizzleLogger : false,
});

/**
 * 数据库连接类型别名（业务代码可使用 `Database` 标注 DAL 函数入参/出参）
 */
export type Database = typeof db;

/**
 * Better Auth Drizzle adapter transaction 使用的当前事务。
 * adapter transaction 回调期间设置；认证邮件 Outbox 复用同一事务提交边界。
 */
export type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const authTransactionStorage = new AsyncLocalStorage<DatabaseTransaction>();

export function withCurrentAuthTransaction<T>(
  tx: DatabaseTransaction,
  operation: () => Promise<T>,
): Promise<T> {
  return authTransactionStorage.run(tx, operation);
}

/**
 * 读取当前 Better Auth adapter 事务（无活动事务时返回 null，不抛错）。
 *
 * 供需要按「有 / 无事务上下文」分支决策的调用方使用——issue #77：better-auth
 * 1.7.3 的 reset-password / forget-password 通知回调（onPasswordReset /
 * sendResetPassword）在 adapter 事务之外执行，认证邮件 Outbox 需在此场景
 * 降级为独立连接写入。严格语义（无事务必抛）见 {@link requireCurrentAuthTransaction}。
 */
export function getCurrentAuthTransaction(): DatabaseTransaction | null {
  return authTransactionStorage.getStore() ?? null;
}

/**
 * 读取当前 Better Auth adapter 事务（严格版：无活动事务必抛）。
 *
 * @throws 无事务上下文时抛出 "Auth email outbox requires an active transaction"
 */
export function requireCurrentAuthTransaction(): DatabaseTransaction {
  const tx = getCurrentAuthTransaction();
  if (!tx) throw new Error("Auth email outbox requires an active transaction");
  return tx;
}
