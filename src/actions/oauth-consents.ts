"use server";

/**
 * OAuth 授权撤销的服务端补充：删除某客户端已签发的 access/refresh token。
 *
 * Better Auth 的 consent 删除接口只删授权记录，不吊销已签发令牌；本 Action
 * 在 UI 删除 consent 前先吊销令牌，确保“移除授权”立即生效。
 */
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { oauthAccessToken, oauthRefreshToken } from "@/db/schema/oauth-provider";
import { getCachedSession } from "@/lib/auth/cached-session";

export type RevokeOAuthApplicationResult =
  | { ok: true }
  | { ok: false; error: { code: string; message: string } };

export async function revokeOAuthApplicationAction(
  clientId: string,
): Promise<RevokeOAuthApplicationResult> {
  const session = await getCachedSession();
  const userId = session?.user?.id;
  if (!userId) {
    return { ok: false, error: { code: "UNAUTHORIZED", message: "请先登录" } };
  }
  if (typeof clientId !== "string" || clientId.length === 0) {
    return { ok: false, error: { code: "BAD_REQUEST", message: "参数无效" } };
  }
  // access → refresh（access.refresh_id 外键依赖刷新令牌）
  await db
    .delete(oauthAccessToken)
    .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId)));
  await db
    .delete(oauthRefreshToken)
    .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)));
  return { ok: true };
}
