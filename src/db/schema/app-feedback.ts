/**
 * App 反馈表（`app_feedback`，P3-04 / APP API-48）。
 *
 * 口径（`06_更新_反馈_诊断_社区.md:645-698`）：
 * - `clientFeedbackId`（UUIDv7）由端侧生成，`(device_id, client_feedback_id)` 唯一，
 *   同键重放返回同一 `feedbackId` 且 `replayed=true`；
 * - 正文 1~1000 字（服务端契约上限），不自动附带设备标识、域名、日志与令牌；
 * - `includeDiagnostics=true` 时 `diagnostic_bundle_id` 必填且须属于本设备；
 *   通道关闭时该字段只作本地引用，不落库（写入前已被校验层剥离）。
 */
import { boolean, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";
import { diagnosticBundles } from "@/db/schema/diagnostic-bundles";
import { users } from "@/db/schema/users";

/**
 * 反馈行。
 *
 * @remarks
 * - `device_id` 级联删除：设备移除后其反馈不再可用（账号侧只看统计口径）；
 * - `account_id` 置空：账号注销不牵连设备侧反馈归档；
 * - `diagnostic_bundle_id` 置空：诊断包按保留策略清理后反馈仍可追溯。
 */
export const appFeedback = pgTable(
  "app_feedback",
  {
    /** 对外 `feedbackId`（`fb_` 前缀） */
    id: text("id").primaryKey(),
    /** 提交设备（令牌主体） */
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 归属账号（游客设备为空） */
    accountId: text("account_id").references(() => users.id, { onDelete: "set null" }),
    /** 端侧幂等键（UUIDv7） */
    clientFeedbackId: text("client_feedback_id").notNull(),
    /** 分类（`bug`/`suggestion`/`content`/`other`） */
    category: text("category").notNull(),
    /** 正文（1~1000 字符） */
    content: text("content").notNull(),
    /** 联系方式（可空，最长 254） */
    contactEmail: text("contact_email"),
    /** 出问题的站内路由（可空，最长 128） */
    page: text("page"),
    /** 是否附带诊断包 */
    includeDiagnostics: boolean("include_diagnostics").notNull().default(false),
    /** 关联诊断包（仅 `include_diagnostics=true` 时非空） */
    diagnosticBundleId: text("diagnostic_bundle_id").references(() => diagnosticBundles.id, {
      onDelete: "set null",
    }),
    /** 端侧已脱敏 traceId（可空） */
    traceId: text("trace_id"),
    /** 客户端语义版本 + 构建号 */
    appVersion: text("app_version").notNull(),
    /** 平台与版本 */
    os: text("os").notNull(),
    /** BCP-47 语言标记 */
    locale: text("locale").notNull(),
    /** 处理状态（`received`/`reviewing`/`closed`） */
    status: text("status").notNull().default("received"),
    /** 提交时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("app_feedback_device_client_uidx").on(table.deviceId, table.clientFeedbackId),
    index("app_feedback_device_created_idx").on(table.deviceId, table.createdAt),
  ],
);

/** 反馈行类型 */
export type AppFeedback = typeof appFeedback.$inferSelect;

/** 反馈插入类型 */
export type NewAppFeedback = typeof appFeedback.$inferInsert;
