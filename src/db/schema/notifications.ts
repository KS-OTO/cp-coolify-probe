/**
 * 消息通知表（站内通知）。
 *
 * v2.1 新增：Admin 广播（notifications.edit）与安全事件（2FA 变更/新设备/改密）
 * 写入；U/A 端顶部铃铛消费同一组端点。
 */
import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "./users";

/**
 * 消息通知表
 */
export const notifications = pgTable(
  "notifications",
  {
    /** 主键（Nano ID 21 字符） */
    id: text("id").primaryKey(),
    /** 接收用户 */
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 通知类型：system（系统）/ security（安全）/ todo（待办） */
    type: text("type", { enum: ["system", "security", "todo"] })
      .notNull()
      .default("system"),
    /** 标题 */
    title: text("title").notNull(),
    /** 内容 */
    content: text("content").notNull(),
    /** 跳转链接（可空） */
    link: text("link"),
    /** 是否已读（默认未读） */
    isRead: boolean("is_read").notNull().default(false),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // F6 多角色审查：铃铛未读角标/通知列表按 userId 高频过滤
  // 未读查询 `WHERE user_id = ? AND is_read = false` 走复合索引，避免回表过滤
  (table) => [
    index("notifications_user_id_idx").on(table.userId),
    index("notifications_user_unread_idx").on(table.userId, table.isRead),
  ],
);

/** notifications 表单行类型 */
export type Notification = typeof notifications.$inferSelect;
/** notifications 表插入类型 */
export type NewNotification = typeof notifications.$inferInsert;

/**
 * 通知类型枚举
 */
export const notificationTypeValues = ["system", "security", "todo"] as const;
export type NotificationType = (typeof notificationTypeValues)[number];
