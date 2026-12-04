/**
 * 用户自助资料数据访问层（契约 §7.2.7 profile.*）
 *
 * 仅本人作用域：所有查询按 session userId 过滤，杜绝水平越权。
 */
import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";

import { db } from "@/db";
import { sessions, users } from "@/db/schema/users";

/** 用户资料 DTO */
export interface ProfileDTO {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  image: string | null;
  bio: string | null;
  timezone: string | null;
  locale: string | null;
  role: string;
  /** 是否被禁用（双通道认证校验，P0-2） */
  banned: boolean;
  createdAt: Date;
}

/** 会话 DTO（本人） */
export interface ProfileSessionDTO {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  expiresAt: Date;
  isCurrent: boolean;
}

/**
 * 获取当前用户资料。
 *
 * @param userId - 当前用户
 * @returns 资料或 null
 */
export async function getProfile(userId: string): Promise<ProfileDTO | null> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image,
    bio: row.bio,
    timezone: row.timezone,
    locale: row.locale,
    role: row.role ?? "user",
    banned: row.banned,
    createdAt: row.createdAt,
  };
}

/**
 * 查询当前用户会话列表（按创建时间倒序）。
 *
 * @param userId - 当前用户
 * @param currentSessionId - 当前会话 id（标记 isCurrent）
 * @returns 会话列表
 */
export async function listProfileSessions(
  userId: string,
  currentSessionId: string,
): Promise<ProfileSessionDTO[]> {
  const rows = await db
    .select({
      id: sessions.id,
      ipAddress: sessions.ipAddress,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.createdAt))
    .limit(50);
  return rows.map((row) => ({
    ...row,
    isCurrent: row.id === currentSessionId,
  }));
}

/**
 * 吊销指定会话（禁止吊销当前会话，由 procedure 层校验）。
 *
 * @param sessionId - 会话 id
 * @param userId - 归属用户
 * @returns 是否成功（越权/不存在返回 false）
 */
export async function revokeProfileSession(sessionId: string, userId: string): Promise<boolean> {
  // P1-1 修复：归属并入删除条件（先验后删），杜绝「先删后验」IDOR——
  // 越权/不存在均不删除任何行，直接返回 false（procedure 层转 404 模糊）。
  const [row] = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .returning();
  return row !== undefined;
}

/**
 * 管理员视角：查询指定用户全部会话（契约 §7.2.9 users.sessions）。
 *
 * @param userId - 目标用户
 * @returns 会话列表
 */
export async function listUserSessionsForAdmin(userId: string): Promise<ProfileSessionDTO[]> {
  // #138：过滤已过期会话（与用户侧「活跃会话」口径对齐）
  const rows = await db
    .select({
      id: sessions.id,
      ipAddress: sessions.ipAddress,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.createdAt))
    .limit(50);
  return rows.map((row) => ({ ...row, isCurrent: false }));
}

/**
 * 管理员视角：强制下线目标用户全部会话（契约 §7.2.9 users.forceLogout）。
 *
 * @param userId - 目标用户
 * @returns 下线条数
 */
export async function forceLogoutUser(userId: string): Promise<number> {
  const rows = await db.delete(sessions).where(eq(sessions.userId, userId)).returning();
  const { revokeOAuthTokensForUser } = await import("./users");
  await revokeOAuthTokensForUser(userId).catch(() => undefined);
  return rows.length;
}

/**
 * 用户工作台统计（U8 多角色审查：dashboard 统计卡真实化）。
 *
 * 返回当前用户的可信计数，替代此前硬编码的 `0`/「在线」假数据。
 * 三个维度均为用户自有数据的轻量 $count/$max 查询（配合 F6 索引）。
 *
 * @param userId - 当前用户
 * @returns 登录次数 / 活跃会话数 / 未读通知数 / 最近登录时间
 */
export async function getUserDashboardOverview(userId: string): Promise<{
  loginCount: number;
  activeSessions: number;
  unreadNotifications: number;
  lastLoginAt: Date | null;
}> {
  const [{ loginLogs }, { notifications }] = await Promise.all([
    import("@/db/schema/audit-logs"),
    import("@/db/schema/notifications"),
  ]);
  const now = new Date();

  const [loginCount, lastLoginRow, activeSessions, unreadNotifications] = await Promise.all([
    db.$count(loginLogs, and(eq(loginLogs.userId, userId), eq(loginLogs.result, "success"))),
    db
      .select({ createdAt: loginLogs.createdAt })
      .from(loginLogs)
      .where(and(eq(loginLogs.userId, userId), eq(loginLogs.result, "success")))
      .orderBy(desc(loginLogs.createdAt))
      .limit(1),
    db.$count(sessions, and(eq(sessions.userId, userId), gt(sessions.expiresAt, now))),
    db.$count(
      notifications,
      and(eq(notifications.userId, userId), eq(notifications.isRead, false)),
    ),
  ]);

  return {
    loginCount,
    activeSessions,
    unreadNotifications,
    lastLoginAt: lastLoginRow[0]?.createdAt ?? null,
  };
}

/**
 * 最近登录/失败活动（U8 多角色审查：dashboard「最近活动」真实化）。
 *
 * 替代此前 mock 的「查看数据报表/导出用户列表」假条目——审计页同源数据
 * （login_logs 只写不改，天然可信）。
 *
 * @param userId - 当前用户
 * @param limit - 条数上限（默认 5）
 * @returns 活动条目（时间倒序）
 */
export async function listRecentLoginLogs(
  userId: string,
  limit = 5,
): Promise<Array<{ id: string; createdAt: Date; result: string; failReason: string | null }>> {
  const { loginLogs } = await import("@/db/schema/audit-logs");
  const rows = await db
    .select({
      id: loginLogs.id,
      createdAt: loginLogs.createdAt,
      result: loginLogs.result,
      failReason: loginLogs.failReason,
    })
    .from(loginLogs)
    .where(eq(loginLogs.userId, userId))
    .orderBy(desc(loginLogs.createdAt))
    .limit(limit);
  return rows;
}
