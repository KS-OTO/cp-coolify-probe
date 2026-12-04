/**
 * better-auth api-key 插件表（#135/#136 落地：API Key 生成/生命周期/验证统交 better-auth）。
 *
 * 模型名 `apikey`（better-auth drizzle adapter 按 model name 映射）；
 * 字段集由 @better-auth/api-key 插件 schema 定义（运行时内省核对）。
 *
 * 安全红线：`key` 列仅存哈希；prefix/start 为可读前缀标识。
 */
import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * better-auth apikey 表
 */
export const apikey = pgTable(
  "apikey",
  {
    /** 主键（better-auth 生成） */
    id: text("id").primaryKey(),
    /** 插件配置 ID（默认 "default"） */
    configId: text("config_id").notNull().default("default"),
    /** Key 名称 */
    name: text("name"),
    /** 明文起始字符（prefix 含入，用于列表识别） */
    start: text("start"),
    /** 归属引用（user-owned → userId；organization-owned → orgId） */
    referenceId: text("reference_id").notNull(),
    /** 明文前缀（可自定义，默认空） */
    prefix: text("prefix"),
    /** 完整 Key 的哈希（只存哈希，查询键） */
    key: text("key").notNull(),
    /** 请求配额补充间隔（毫秒，可选） */
    refillInterval: integer("refill_interval"),
    /** 请求配额补充数量（可选） */
    refillAmount: integer("refill_amount"),
    /** 上次配额补充时间 */
    lastRefillAt: timestamp("last_refill_at", { withTimezone: true }),
    /** 启用状态（停用即拒绝验证） */
    enabled: boolean("enabled").notNull().default(true),
    /** 是否启用 Key 级限流 */
    rateLimitEnabled: boolean("rate_limit_enabled").notNull().default(true),
    /** 限流窗口（毫秒） */
    rateLimitTimeWindow: integer("rate_limit_time_window"),
    /** 窗口内最大请求数 */
    rateLimitMax: integer("rate_limit_max"),
    /** 已请求次数（窗口内） */
    requestCount: integer("request_count"),
    /** 剩余请求数（配额模式） */
    remaining: integer("remaining"),
    /** 最近一次请求时间 */
    lastRequest: timestamp("last_request", { withTimezone: true }),
    /** 过期时间（NULL = 不过期） */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    /** 更新时间 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    /** Key 级权限（JSON 字符串，server-only 写入） */
    permissions: text("permissions"),
    /** 元数据（JSON 字符串，应用自定义） */
    metadata: text("metadata"),
  },
  (table) => [
    index("apikey_reference_id_idx").on(table.referenceId),
    index("apikey_config_id_idx").on(table.configId),
    index("apikey_key_idx").on(table.key),
  ],
);

/** apikey 表单行类型 */
export type ApiKeyRecord = typeof apikey.$inferSelect;
/** apikey 插入类型 */
export type NewApiKeyRecord = typeof apikey.$inferInsert;
