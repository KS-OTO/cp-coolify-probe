/**
 * App 通知表（`app_notifications`，P3-04 / APP API-36、API-37）。
 *
 * 口径（`06_更新_反馈_诊断_社区.md:233-313`）：
 * - 正文只存 messageKey（`titleKey`/`bodyKey`），不存明文长文，也不存域名与命中明细；
 * - 保留 30 天（`expires_at`，由保留策略清理，读取侧同时按 `expires_at` 过滤）；
 * - `scope=self` 只含「账号级通知 + 本设备通知」，`scope=group` 含账号下全部通知；
 * - 账户与后台 `notifications`（better-auth 站内通知）是两张表，不共用。
 */
import { boolean, index, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";
import { users } from "@/db/schema/users";

/**
 * App 通知行。
 *
 * @remarks
 * - `device_id` 为空表示账号级通知（如权益变更、订阅到期），登录设备均可见；
 * - `device_id` 级联删除：设备移除后其专属通知一并消失；
 * - `read_at` 与 `read` 冗余保存，前者供端侧展示「已读时间」，后者供过滤与角标。
 */
export const appNotifications = pgTable(
  "app_notifications",
  {
    /** 对外 `notificationId`（`ntf_` 前缀） */
    id: text("id").notNull(),
    /** 归属账号 */
    accountId: text("account_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 目标设备（空 = 账号级） */
    deviceId: text("device_id").references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 通知类别（`protection`/`policy`/`device`/`subscription`/`community`/`groupAlert`/`statsConsent`） */
    kind: text("kind").notNull(),
    /** 标题 messageKey */
    titleKey: text("title_key").notNull(),
    /** 正文 messageKey */
    bodyKey: text("body_key").notNull(),
    /** 站内深链（相对路径，可空） */
    deepLink: text("deep_link"),
    /** 是否已读 */
    read: boolean("read").notNull().default(false),
    /** 已读时间（未读为空） */
    readAt: timestamp("read_at", { withTimezone: true }),
    /** 来源（服务端只写 `cloud`；`local` 由端侧本地缓存使用） */
    source: text("source").notNull().default("cloud"),
    /** 严重度（`info`/`warning`/`critical`） */
    severity: text("severity").notNull().default("info"),
    /** 关联实体标识（方案/设备/订阅等，可空） */
    relatedEntityId: text("related_entity_id"),
    /** 生成时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 过期时间（生成时间 + 30 天） */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    // 按 `created_at` 分区后主键必须包含分区键（PG 约束）：`id` 单独不再唯一
    primaryKey({ columns: [table.id, table.createdAt], name: "app_notifications_pkey" }),
    index("app_notifications_account_created_idx").on(table.accountId, table.createdAt),
    index("app_notifications_device_created_idx").on(table.deviceId, table.createdAt),
  ],
);

/** 通知行类型 */
export type AppNotification = typeof appNotifications.$inferSelect;

/** 通知插入类型 */
export type NewAppNotification = typeof appNotifications.$inferInsert;
