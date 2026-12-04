/**
 * API Key 续期数据访问（#136：管理台「延长一年」单一口径）。
 *
 * 从 `./api-keys` 拆出以满足单文件 ≤500 行门禁；导出仍经 `./api-keys` 转出，
 * 调用方（action / 测试替身）无需改动导入路径。
 */
import "server-only";
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { apikey } from "@/db/schema/api-key";
import { apiKeys } from "@/db/schema/api-keys";

/** 续期固定延长时长（管理台只提供「延长一年」这一种口径，避免引入时长选择面）。 */
export const API_KEY_RENEW_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * 将 active Key 的过期时间重置为「现在 + 一年」（插件行优先）。
 *
 * 红线：只续期 `enabled=true` / `status='active'` 的行——已吊销或已过期的 Key
 * 不能被续期复活（过期 ≠ 吊销，但两者都要求重新签发，避免凭据状态机被绕过）。
 *
 * @param id - Key ID
 * @param userId - 归属过滤（本人路径必传，管理台缺省）
 * @param now - 当前时刻（测试注入）
 * @returns 是否续期成功（不存在/非 active 返回 false）
 */
export async function renewApiKeyExpiry(
  id: string,
  userId?: string,
  now: Date = new Date(),
): Promise<boolean> {
  const expiresAt = new Date(now.getTime() + API_KEY_RENEW_WINDOW_MS);
  const pluginConditions = [eq(apikey.id, id), eq(apikey.enabled, true)];
  if (userId) {
    pluginConditions.push(eq(apikey.referenceId, userId));
  }
  const pluginUpdated = await db
    .update(apikey)
    .set({ expiresAt, updatedAt: now })
    .where(and(...pluginConditions))
    .returning({ id: apikey.id });
  if (pluginUpdated.length > 0) return true;

  const conditions = [eq(apiKeys.id, id), eq(apiKeys.status, "active")];
  if (userId) {
    conditions.push(eq(apiKeys.userId, userId));
  }
  const [row] = await db
    .update(apiKeys)
    .set({ expiresAt })
    .where(and(...conditions))
    .returning();
  return row !== undefined;
}
