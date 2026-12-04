import { headers } from "next/headers";

import {
  ensureSessionServer,
  sessionOptionsServer,
  type Session,
} from "@better-auth-ui/core/server";

import { auth } from "@/lib/auth";
import { getCachedSession } from "@/lib/auth/cached-session";
import type { QueryClientInstance } from "@/lib/auth/query-client";

/**
 * 服务端会话 SSR 种子（受保护布局共用，settings/[path] 先例的抽取版）。
 *
 * 目标（体验审查 2026-08）：dashboard/admin 布局守卫已调用 getCachedSession
 * （React.cache 请求级缓存），复用结果并以官方 `sessionOptions(...).queryKey`
 * （["auth","getSession"]）写入 QueryClient 再脱水——客户端 NavUser/UserButton
 * 首帧直接复用服务端会话，消除「每次导航重复 get-session + 用户按钮区域闪烁」。
 *
 * - 未登录/无缓存 → ensureSession 兜底（仍不抛错）
 * - 每个 server request 必须使用新 QueryClient（getQueryClient server 分支已满足）
 *
 * @param queryClient - 当前请求的 QueryClient（服务端新建实例）
 * @returns 当前会话（可能为 null）
 */
export async function seedSessionQuery(queryClient: QueryClientInstance): Promise<Session | null> {
  const requestHeaders = await headers();
  const cachedSession = await getCachedSession();
  if (cachedSession) {
    queryClient.setQueryData(
      sessionOptionsServer(auth, { headers: requestHeaders }).queryKey,
      cachedSession,
    );
    return cachedSession;
  }
  return ensureSessionServer(queryClient, auth, { headers: requestHeaders });
}
