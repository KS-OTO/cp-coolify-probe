/**
 * 最近认证时间写入（`users.last_auth_at`）。
 *
 * 两路写入：后台会话创建（强制）与 APP JWT 验签成功（5 分钟节流）。
 * 两路取 `greatest` 语义由「只在新值更晚时更新」保证。
 */
import "server-only";
import { and, eq, isNull, lt, or } from "drizzle-orm";

import { db } from "@/db";
import { users } from "@/db/schema/users";

/** 节流窗口（APP 每请求都写会放大写压力） */
export const LAST_AUTH_THROTTLE_MS = 5 * 60 * 1000;

/**
 * 节流写最近认证时间（距上次不足窗口则跳过）。
 *
 * @param userId - 用户 ID
 * @param now - 认证时刻
 * @param throttleMs - 节流窗口（毫秒）
 */
export async function touchUserLastAuth(
  userId: string,
  now: Date = new Date(),
  throttleMs: number = LAST_AUTH_THROTTLE_MS,
): Promise<void> {
  const cutoff = new Date(now.getTime() - throttleMs);
  await db
    .update(users)
    .set({ lastAuthAt: now })
    .where(and(eq(users.id, userId), or(isNull(users.lastAuthAt), lt(users.lastAuthAt, cutoff))));
}

/**
 * 强制写最近认证时间（后台会话创建；不节流）。
 *
 * @param userId - 用户 ID
 * @param now - 认证时刻
 */
export async function forceUserLastAuth(userId: string, now: Date = new Date()): Promise<void> {
  await db.update(users).set({ lastAuthAt: now }).where(eq(users.id, userId));
}
