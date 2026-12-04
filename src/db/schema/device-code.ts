/**
 * better-auth `deviceCode` 表（官方 deviceAuthorization 插件，RFC 8628）。
 *
 * 字段集由 better-auth 1.7 `schema.deviceCode` 定义（`userCodeLength=8`）：
 * - `deviceCode` / `userCode` 均为唯一索引（生成冲突重试依赖数据库唯一约束）；
 * - `expiresAt` 建普通索引，过期轮询与清理按时间扫描；
 * - `status` 取值 `pending` / `approved` / `denied`（插件内部状态机）；
 * - `pollingInterval` 单位为**毫秒**（插件按 `Date.now() - lastPolledAt` 比较）。
 *
 * 安全红线：`userId` 仅在已登录用户通过 GET `/device` 认领后写入；表本身不含
 * 任何令牌或明文凭据，`deviceCode` 是设备侧持有的一次性不透明串。
 *
 * @remarks
 * - 模型名 `deviceCode` 由 drizzle adapter 按名查找（`config.ts` 的
 *   `authAdapterSchema.deviceCode`）；
 * - 物理表名采用 snake_case（`device_code`），列名同为 snake_case。
 */
import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * better-auth 设备授权码表。
 */
export const deviceCode = pgTable(
  "device_code",
  {
    /** 主键（better-auth 生成） */
    id: text("id").primaryKey(),
    /** 设备侧持有的一次性不透明串（设备轮询凭据） */
    deviceCode: text("device_code").notNull(),
    /** 用户侧输入的短码（默认 8 位，大写字母 + 数字） */
    userCode: text("user_code").notNull(),
    /** 认领该请求的用户（仅登录用户通过 GET /device 写入） */
    userId: text("user_id"),
    /** 过期时间（默认签发后 30 分钟） */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** 状态机：pending / approved / denied */
    status: text("status").notNull(),
    /** 最近一次设备轮询时间（慢轮询限流依据） */
    lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
    /** 允许的轮询间隔（毫秒） */
    pollingInterval: integer("polling_interval"),
    /** 发起授权的客户端标识 */
    clientId: text("client_id"),
    /** 请求的授权范围（空格分隔） */
    scope: text("scope"),
  },
  (table) => [
    uniqueIndex("device_code_device_code_unique").on(table.deviceCode),
    uniqueIndex("device_code_user_code_unique").on(table.userCode),
    index("device_code_expires_at_idx").on(table.expiresAt),
  ],
);

/** device_code 表单行类型 */
export type DeviceCodeRecord = typeof deviceCode.$inferSelect;
/** device_code 插入类型 */
export type NewDeviceCodeRecord = typeof deviceCode.$inferInsert;
