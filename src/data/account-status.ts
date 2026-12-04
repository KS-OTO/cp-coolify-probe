/**
 * 账号封禁/撤销判定（APP JWT 与设备令牌共用）。
 *
 * 语义：
 * - `users.banned=true` 且 `ban_expires` 为空或未到期 → 阻断；
 * - 到期封禁自动失效（不需要后台解封）；
 * - `identity_revocations` 未过期行 → 阻断（封禁/强制下线/删号）。
 *
 * 30s 进程缓存：封禁传播 ≤60s（30s 缓存 + 30s 拉取），且业务请求不每请求读 identity。
 */
import "server-only";
import { and, eq, gt, isNull, or } from "drizzle-orm";

import { db } from "@/db";
import { identityRevocations } from "@/db/schema/identity-revocations";
import { users } from "@/db/schema/users";

/** 缓存 TTL（毫秒） */
const BLOCKED_TTL_MS = 30_000;

const cache = new Map<string, { blocked: boolean; expiresAt: number }>();

/**
 * 账号是否被阻断（封禁未到期 / 撤销短名单命中 / 用户不存在）。
 *
 * @param userId - 用户 ID
 * @param now - 判定时刻（测试注入）
 * @returns 是否阻断
 */
export async function isAccountBlocked(userId: string, now: Date = new Date()): Promise<boolean> {
  const cached = cache.get(userId);
  if (cached && cached.expiresAt > now.getTime()) return cached.blocked;

  const [row] = await db
    .select({ banned: users.banned, banExpires: users.banExpires })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) {
    cache.set(userId, { blocked: true, expiresAt: now.getTime() + BLOCKED_TTL_MS });
    return true;
  }
  const banActive = row.banned && (row.banExpires === null || row.banExpires > now);
  if (banActive) {
    cache.set(userId, { blocked: true, expiresAt: now.getTime() + BLOCKED_TTL_MS });
    return true;
  }
  const [revocation] = await db
    .select({ userId: identityRevocations.userId })
    .from(identityRevocations)
    .where(
      and(
        eq(identityRevocations.userId, userId),
        or(isNull(identityRevocations.expiresAt), gt(identityRevocations.expiresAt, now)),
      ),
    )
    .limit(1);
  const blocked = revocation !== undefined;
  cache.set(userId, { blocked, expiresAt: now.getTime() + BLOCKED_TTL_MS });
  return blocked;
}

/** 测试/管理操作后清缓存（解封立即生效） */
export function clearAccountBlockedCache(userId?: string): void {
  if (userId === undefined) cache.clear();
  else cache.delete(userId);
}
