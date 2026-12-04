/**
 * App 通知数据访问层（P3-04：APP API-36 / API-37）。
 *
 * 纪律：
 * - 读取一律带 `expires_at > now`（30 天保留，到点即不可见）；
 * - `scope=self` 只覆盖「账号级通知 + 本设备通知」，`group` 覆盖账号下全部；
 * - 已读写入按 `id` 自然幂等（重复标记不计入 `updatedCount`）；
 * - 归属校验在写入前由调用方以 {@link countVisibleNotifications} 完成，
 *   不泄露「存在但不属于你」。
 */
import "server-only";
import { and, count, eq, gt, inArray, isNull, or, sql, type SQL } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { appNotifications, type AppNotification } from "@/db/schema/app-notifications";
import type { NotificationKind, NotificationScope } from "@/lib/contract/app-notifications";

/** keyset 游标（`created_at` + `notificationId`，降序） */
export interface NotificationCursor {
  /** 上一页末条的生成时间 */
  createdAt: Date;
  /** 上一页末条的标识 */
  notificationId: string;
}

/**
 * 范围条件（账号 + 保留窗口 + 视角）。
 *
 * @param accountId - 账号标识
 * @param deviceId - 调用方设备（账号令牌未绑定设备时为 null）
 * @param scope - 视角
 * @param now - 当前时刻（保留窗口判定）
 * @returns SQL 条件
 */
function scopeCondition(
  accountId: string,
  deviceId: string | null,
  scope: NotificationScope,
  now: Date,
): SQL {
  const visible: SQL[] = [
    eq(appNotifications.accountId, accountId),
    gt(appNotifications.expiresAt, now),
  ];
  if (scope === "self") {
    const self =
      deviceId === null
        ? isNull(appNotifications.deviceId)
        : or(isNull(appNotifications.deviceId), eq(appNotifications.deviceId, deviceId));
    if (self !== undefined) visible.push(self);
  }
  return and(...visible) ?? sql`true`;
}

/** 列表入参 */
export interface ListAppNotificationsInput {
  /** 账号标识 */
  accountId: string;
  /** 调用方设备（账号令牌未绑定设备时为 null） */
  deviceId: string | null;
  /** 视角 */
  scope: NotificationScope;
  /** 仅未读 */
  unreadOnly: boolean;
  /** 单一类别过滤 */
  kind: NotificationKind | undefined;
  /** 游标 */
  cursor: NotificationCursor | undefined;
  /** 取条数（调用方按 `limit + 1` 探测 `hasMore`） */
  limit: number;
  /** 当前时刻 */
  now: Date;
  /** 事务客户端 */
  client?: DbClient;
}

/**
 * 查询通知列表（`created_at`、`id` 双列降序）。
 *
 * @param input - 查询入参
 * @returns 通知行
 */
export async function listAppNotifications(
  input: ListAppNotificationsInput,
): Promise<AppNotification[]> {
  const conditions: SQL[] = [
    scopeCondition(input.accountId, input.deviceId, input.scope, input.now),
  ];
  if (input.unreadOnly) conditions.push(eq(appNotifications.read, false));
  if (input.kind !== undefined) conditions.push(eq(appNotifications.kind, input.kind));
  if (input.cursor !== undefined) {
    conditions.push(
      sql`(${appNotifications.createdAt}, ${appNotifications.id}) < (${input.cursor.createdAt.toISOString()}::timestamptz, ${input.cursor.notificationId})`,
    );
  }

  return resolveClient(input.client)
    .select()
    .from(appNotifications)
    .where(and(...conditions))
    .orderBy(sql`${appNotifications.createdAt} desc`, sql`${appNotifications.id} desc`)
    .limit(input.limit);
}

/**
 * 统计未读数（与列表同一视角口径，不受 `kind`/`unreadOnly` 影响）。
 *
 * @param input - 查询入参
 * @returns 未读条数
 */
export async function countUnreadNotifications(input: {
  accountId: string;
  deviceId: string | null;
  scope: NotificationScope;
  now: Date;
  client?: DbClient;
}): Promise<number> {
  const [row] = await resolveClient(input.client)
    .select({ value: count() })
    .from(appNotifications)
    .where(
      and(
        scopeCondition(input.accountId, input.deviceId, input.scope, input.now),
        eq(appNotifications.read, false),
      ),
    );
  return row?.value ?? 0;
}

/**
 * 统计可见条数（归属校验：少于请求数即含他人或不可见通知）。
 *
 * @param input - 查询入参
 * @returns 可见条数
 */
export async function countVisibleNotifications(input: {
  accountId: string;
  deviceId: string | null;
  scope: NotificationScope;
  ids: string[];
  now: Date;
  client?: DbClient;
}): Promise<number> {
  if (input.ids.length === 0) return 0;
  const [row] = await resolveClient(input.client)
    .select({ value: count() })
    .from(appNotifications)
    .where(
      and(
        scopeCondition(input.accountId, input.deviceId, input.scope, input.now),
        inArray(appNotifications.id, input.ids),
      ),
    );
  return row?.value ?? 0;
}

/**
 * 标记已读 / 未读（仅改动状态确实变化的行）。
 *
 * @param input - 写入入参
 * @returns 实际变更条数
 */
export async function markNotificationsRead(input: {
  accountId: string;
  deviceId: string | null;
  scope: NotificationScope;
  ids: string[] | undefined;
  all: boolean;
  read: boolean;
  now: Date;
  client?: DbClient;
}): Promise<number> {
  const conditions: SQL[] = [
    scopeCondition(input.accountId, input.deviceId, input.scope, input.now),
  ];
  if (!input.all) {
    if (input.ids === undefined || input.ids.length === 0) return 0;
    conditions.push(inArray(appNotifications.id, input.ids));
  }
  conditions.push(eq(appNotifications.read, !input.read));

  const rows = await resolveClient(input.client)
    .update(appNotifications)
    .set({ read: input.read, readAt: input.read ? input.now : null })
    .where(and(...conditions))
    .returning({ id: appNotifications.id });
  return rows.length;
}
