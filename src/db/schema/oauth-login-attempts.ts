import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * OAuth 登录尝试记录（v2.2.5 契约 §3.2，判定传递通道）。
 *
 * mapProfileToUser 插入（一次回调一条，含原始外部角色数组），
 * session.create.before 原子消费（consumed_at 置位，拒绝也置位防重复判定）。
 *
 * - 解决 v2.2.4 审查 P0：不把 users 表当请求间传递通道（拒绝登录不污染快照、并发不覆盖）
 * - 多角色无损：roles jsonb 存原始数组（逗号拼接废止，P1-6 修缮）
 * - TTL：created_at 超 10 分钟视为过期（查询过滤；定时清理 P2）
 */
export const oauthLoginAttempts = pgTable(
  "oauth_login_attempts",
  {
    id: text("id").primaryKey(),
    /** OAuth 源 provider_id */
    providerId: text("provider_id").notNull(),
    /** 第三方账号 sub */
    accountId: text("account_id").notNull(),
    /** 原始外部角色数组（无损多角色） */
    roles: jsonb("roles").$type<string[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 判定处理后置位（通过/拒绝均置位；NULL=待消费） */
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => [index().on(table.providerId, table.accountId, table.createdAt)],
);

/** oauth_login_attempts 表单行类型 */
export type OAuthLoginAttempt = typeof oauthLoginAttempts.$inferSelect;
/** oauth_login_attempts 插入类型 */
export type NewOAuthLoginAttempt = typeof oauthLoginAttempts.$inferInsert;
