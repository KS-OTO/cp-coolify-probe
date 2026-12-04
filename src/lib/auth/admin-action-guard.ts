/**
 * 高风险管理员 Server Action 的统一守卫。
 *
 * Server Action 没有经过 oRPC `requirePermission` 中间件，必须在入口自行补齐
 * 与 REST 同口径的三道门：管理员实时裁决 → 2FA 策略 → 敏感操作限流。
 * 仅用于无 REST 面的 keep-internal 管理动作（重置密码 / 重置 2FA 等）。
 */
import "server-only";
import { headers } from "next/headers";

import { resolveClientIp } from "@/lib/net/client-ip";
import { checkSensitiveRateLimit } from "@/server/middlewares/rate-limit";

import { requireAdminWithSession, type AdminSessionResult } from "./guards";

export interface SensitiveAdminSession {
  ok: true;
  session: Extract<AdminSessionResult, { ok: true }>["session"];
  headers: Headers;
}

export type SensitiveAdminGuardResult =
  | SensitiveAdminSession
  | Extract<AdminSessionResult, { ok: false }>;

/**
 * 校验管理员会话、2FA 策略与敏感操作限流。
 *
 * @returns 通过时附带一次性请求头快照；失败时返回 ActionResult 形状错误
 */
export async function requireSensitiveAdmin(): Promise<SensitiveAdminGuardResult> {
  const guard = await requireAdminWithSession();
  if (!guard.ok) return guard;

  const requestHeaders = new Headers(await headers());
  const { isTwoFactorRequired, isUserTwoFactorEnabled } =
    await import("@/lib/auth/two-factor-policy");
  if (await isTwoFactorRequired()) {
    if (!(await isUserTwoFactorEnabled(guard.session.user.id))) {
      return {
        ok: false,
        error: { code: "FORBIDDEN", message: "请先启用两步验证" },
      };
    }
  }

  try {
    await checkSensitiveRateLimit(resolveClientIp(requestHeaders) ?? undefined);
  } catch {
    return {
      ok: false,
      error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" },
    };
  }

  return { ok: true, session: guard.session, headers: requestHeaders };
}
