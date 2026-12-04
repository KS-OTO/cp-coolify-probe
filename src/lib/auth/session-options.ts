/**
 * better-auth 会话选项（issue #179 拆出，避免 config.ts 超行数门禁）。
 *
 * cookieCache 保持关闭：登出/封禁/强制下线对读路径零窗口。
 */
import type { BetterAuthOptions } from "better-auth";

import { DEFAULT_AUTH_POLICY, type AuthPolicy } from "@/lib/auth/policy";

/**
 * 构建会话选项。
 *
 * @param policy - 认证策略（默认 7 天 / 1 天 / 15 分钟）
 * @returns better-auth session 配置
 */
export function buildSessionConfig(
  policy: AuthPolicy = DEFAULT_AUTH_POLICY,
): NonNullable<BetterAuthOptions["session"]> {
  return {
    expiresIn: policy.sessionExpiresIn,
    updateAge: policy.sessionUpdateAge,
    freshAge: policy.sessionFreshAge,
    cookieCache: { enabled: false },
  };
}
