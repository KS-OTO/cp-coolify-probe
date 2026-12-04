/**
 * 消息通知数据访问层
 *
 * 契约 §5.9 / §7.2.8：notifications.list / unreadCount / markRead /
 * markAllRead / adminSend；仅本人可见（越权 404 语义由 procedure 层处理）。
 */
import "server-only";
import { and, count, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { notifications, type NotificationType } from "@/db/schema/notifications";

/** 通知 DTO */
export interface NotificationDTO {
  id: string;
  type: NotificationType;
  title: string;
  content: string;
  link: string | null;
  isRead: boolean;
  createdAt: Date;
}

/** 分页查询入参 */
export interface ListNotificationsParams {
  userId: string;
  page: number;
  pageSize: number;
  /** 已读状态筛选：unread（仅未读）/ read（仅已读）；缺省不过滤 */
  readFilter?: "unread" | "read";
}

/** 分页结果 */
export interface ListNotificationsResult {
  items: NotificationDTO[];
  total: number;
  page: number;
  pageSize: number;
}

/** 创建通知入参 */
export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  content: string;
  link?: string;
}

/**
 * 分页查询用户通知（按创建时间倒序）。
 *
 * @param params - 分页入参（含 userId）
 * @returns 分页结果
 */
export async function listNotifications(
  params: ListNotificationsParams,
): Promise<ListNotificationsResult> {
  const { userId, page, pageSize, readFilter } = params;
  const offset = (page - 1) * pageSize;
  const conditions = [eq(notifications.userId, userId)];
  if (readFilter === "unread") {
    conditions.push(eq(notifications.isRead, false));
  } else if (readFilter === "read") {
    conditions.push(eq(notifications.isRead, true));
  }
  const [items, [totalRow]] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ value: count() })
      .from(notifications)
      .where(and(...conditions)),
  ]);
  return {
    items: items.map(toDTO),
    total: totalRow?.value ?? 0,
    page,
    pageSize,
  };
}

/**
 * 未读通知计数（顶部铃铛徽标）。
 *
 * @param userId - 用户
 * @returns 未读数
 */
export async function countUnreadNotifications(userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
  return row?.value ?? 0;
}

/**
 * 标记单条通知已读（校验归属）。
 *
 * @param id - 通知 id
 * @param userId - 归属用户
 * @returns 是否成功
 */
export async function markNotificationRead(id: string, userId: string): Promise<boolean> {
  const [row] = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .returning();
  return row !== undefined;
}

/**
 * 全部标记已读。
 *
 * @param userId - 用户
 * @returns 更新条数
 */
export async function markAllNotificationsRead(userId: string): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)))
    .returning();
  return rows.length;
}

/**
 * 创建通知（管理员广播 / 系统事件 / 安全事件）。
 *
 * @param input - 通知内容
 * @returns 创建的通知
 */
export async function createNotification(input: CreateNotificationInput): Promise<NotificationDTO> {
  const { nanoid } = await import("nanoid");
  const [row] = await db
    .insert(notifications)
    .values({
      id: nanoid(21),
      userId: input.userId,
      type: input.type,
      title: input.title,
      content: input.content,
      link: input.link ?? null,
    })
    .returning();
  if (!row) {
    throw new Error("notifications 插入失败");
  }
  return toDTO(row);
}

/** 批量创建通知入参（一次 INSERT，避免广播 N+1）。 */
export interface CreateNotificationsInput {
  userIds: readonly string[];
  type: NotificationType;
  title: string;
  content: string;
  link?: string | undefined;
}

/**
 * 批量创建通知（管理员广播 / 角色广播）。
 *
 * @param input - 目标用户与通知内容
 * @returns 插入条数
 */
export async function createNotifications(input: CreateNotificationsInput): Promise<number> {
  if (input.userIds.length === 0) return 0;
  const { nanoid } = await import("nanoid");
  const rows = await db
    .insert(notifications)
    .values(
      input.userIds.map((userId) => ({
        id: nanoid(21),
        userId,
        type: input.type,
        title: input.title,
        content: input.content,
        link: input.link ?? null,
      })),
    )
    .returning({ id: notifications.id });
  return rows.length;
}

/** 行 → DTO 映射 */
function toDTO(row: typeof notifications.$inferSelect): NotificationDTO {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    content: row.content,
    link: row.link,
    isRead: row.isRead,
    createdAt: row.createdAt,
  };
}
