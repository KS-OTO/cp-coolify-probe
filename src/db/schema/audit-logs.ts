import { sql } from "drizzle-orm";

import { check, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * 登录日志表（只写，不可修改）。
 */
export const loginLogs = pgTable(
  "login_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    email: text("email"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    result: text("result").notNull(), // "success" | "error"
    failReason: text("fail_reason"),
    /** 请求关联 ID（写入侧透传；历史行为 null） */
    requestId: uuid("request_id"),
    /** 写入来源（auth-hook / orpc / legacy…；历史行迁移后为 legacy） */
    source: text("source").default("legacy").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  // F6 多角色审查：审计页按 userId 过滤 + created_at 倒序（高频分页查询）。
  // 复合索引同时覆盖「按用户分页」；单独的 created_at 索引服务全量列表。
  (table) => [
    index("login_logs_user_created_idx").on(table.userId, table.createdAt),
    index("login_logs_created_idx").on(table.createdAt),
    check("login_logs_result_check", sql`${table.result} in ('success', 'error')`),
  ],
);

/**
 * 操作日志表（只写，不可修改）。
 *
 * 所有增删改操作记录审计日志。
 */
export const operationLogs = pgTable(
  "operation_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    userName: text("user_name"),
    // 词表 `<resource>.<action>`（如 user.update）；历史行保留旧 CRUD 值
    operationType: text("operation_type").notNull(),
    targetResource: text("target_resource"),
    targetId: text("target_id"),
    summary: text("summary"),
    ip: text("ip"),
    /** 请求关联 ID（写入侧透传；历史行为 null） */
    requestId: uuid("request_id"),
    /** 操作者角色快照（user / admin；匿名或历史行为 null） */
    actorRole: text("actor_role"),
    /** 结果状态：success / error（失败操作也必须有审计） */
    status: text("status").default("success").notNull(),
    /** 失败错误码（ORPCError code 等；成功为 null） */
    errorCode: text("error_code"),
    /** 扩展元信息（脱敏后的小对象；如渠道/来源页面） */
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    /** 写入来源（auth-hook / plugin-hook / orpc / legacy） */
    source: text("source").default("legacy").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  // F6 多角色审查：审计页按 userId 过滤 + created_at 倒序（高频分页查询）。
  // 复合索引同时覆盖「按用户分页」；单独的 created_at 索引服务全量列表。
  (table) => [
    index("operation_logs_user_created_idx").on(table.userId, table.createdAt),
    index("operation_logs_created_idx").on(table.createdAt),
    check("operation_logs_status_check", sql`${table.status} in ('success', 'error')`),
  ],
);
/** login_logs 表单行类型 */
export type LoginLog = typeof loginLogs.$inferSelect;
/** operation_logs 表单行类型 */
export type OperationLog = typeof operationLogs.$inferSelect;
