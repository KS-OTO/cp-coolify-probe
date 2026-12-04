/**
 * legacy `api_keys` 表通道（A-26 只读双读窗口）。
 *
 * 从 `./api-keys` 拆出以满足单文件 ≤500 行门禁；导出仍经 `./api-keys` 转出，
 * 调用方无需改动导入路径。
 *
 * 红线：本模块只读/吊销 legacy 行，不签发、不改写哈希字段。
 */
import "server-only";
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { apiKeys, type ApiKey } from "@/db/schema/api-keys";

/**
 * 按明文 Key 哈希鉴权（legacy 通道，A-26 只读双读窗口）。
 *
 * - 哈希精确匹配 + active + 未过期 → 返回 Key（并更新 lastUsedAt）
 * - 已吊销 / 过期 / 不存在 → null
 *
 * @param plaintext - 请求携带的明文 Key
 * @returns 匹配的 Key 记录或 null
 */
export async function authenticateApiKey(plaintext: string): Promise<ApiKey | null> {
  const keyHash = await crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(plaintext))
    .then((buf) => Buffer.from(buf).toString("hex"));
  const [row] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, keyHash), eq(apiKeys.status, "active")))
    .limit(1);
  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;
  await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id));
  return row;
}

/**
 * 按 id 吊销 legacy 行（插件物理删除后清理双读残留）。
 *
 * @param id - legacy/插件共用行 ID
 * @returns 是否更新到 active 行
 */
export async function revokeLegacyApiKeyById(id: string): Promise<boolean> {
  const updated = await db
    .update(apiKeys)
    .set({ status: "revoked", revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.status, "active")))
    .returning({ id: apiKeys.id });
  return updated.length > 0;
}
