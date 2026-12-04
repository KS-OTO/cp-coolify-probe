/**
 * API Key 表（开放 API 双通道认证凭证）。
 *
 * v2.1 新增：外部客户端经 `Authorization: Bearer otb_live_xxx` 调用 oRPC 端点。
 *
 * 安全红线（契约 §5.8 / §11 红线 1）：
 * - 完整 Key 只在创建时明文展示一次（复制即弃）
 * - DB 仅存 SHA-256 哈希（keyHash）+ 前缀（prefix），禁止存明文
 * - 查询按 keyHash 精确匹配，禁止全表扫描比对
 */
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "./users";

/**
 * API Key 表
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    /** 主键（Nano ID 21 字符） */
    id: text("id").primaryKey(),
    /** 所属用户 */
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Key 名称（如 "生产环境"） */
    name: text("name").notNull(),
    /** 明文前缀（`otb_live_` + 前 4 字符，用于列表识别） */
    prefix: text("prefix").notNull(),
    /** 完整 Key 的 SHA-256 哈希（唯一，只存哈希） */
    keyHash: text("key_hash").notNull().unique(),
    /** 最后使用时间（鉴权通过时更新） */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    /** 过期时间（NULL = 永不过期） */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** 状态：active / revoked */
    status: text("status", { enum: ["active", "revoked"] })
      .notNull()
      .default("active"),
    /** 创建来源（#137：manual=面板会话操作，api=REST 端点经 API Key 认证的自助创建） */
    createdVia: text("created_via", { enum: ["manual", "api"] })
      .notNull()
      .default("manual"),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 吊销时间（revoked 时非空） */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  // F6 多角色审查：API Key 列表/吊销按 userId 高频过滤
  (table) => [index().on(table.userId)],
);

/** api_keys 表单行类型 */
export type ApiKey = typeof apiKeys.$inferSelect;
/** api_keys 表插入类型 */
export type NewApiKey = typeof apiKeys.$inferInsert;

/**
 * api_keys 状态枚举
 */
export const apiKeyStatusValues = ["active", "revoked"] as const;
export type ApiKeyStatus = (typeof apiKeyStatusValues)[number];
