"use client";

/**
 * RUM 业务用户绑定组件（issue #91 G1）。
 *
 * 挂载于 AuthProvider 内部（依赖 useAuth/useSession 上下文）：会话变化时
 * 将 better-auth 用户 ID 绑定到 RUM uid；登出（会话为空）解绑。
 * 仅上报用户 ID，不上报邮箱/用户名（PII 最小化）。
 */
import { useEffect } from "react";

import { useSession } from "@better-auth-ui/react";

import { authClient } from "@/lib/auth/client";
import { setRumUser } from "@/lib/rum";

/**
 * 渲染 null 的副作用组件：观察会话并同步 RUM uid。
 *
 * @remarks authClient 取项目单例（@/lib/auth/client），不经 useAuth 上下文，
 * 使本组件可在任何 Provider 内安全挂载。
 *
 * @returns null
 */
export function RumSessionBinding() {
  const { data: session } = useSession(authClient);
  const userId = session?.user?.id;

  useEffect(() => {
    setRumUser(userId ?? null);
  }, [userId]);

  return null;
}
