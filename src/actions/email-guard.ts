/**
 * 邮件 Server Action 统一守卫（管理员 → 强制 2FA → 敏感操作限流）。
 *
 * @remarks 独立于 `email-support.ts`：后者被纯错误映射测试引用，不应连带
 * 认证/限流模块与数据库初始化。
 */
import { headers } from "next/headers";

import { type AdminSessionResult, requireAdminWithSession } from "@/lib/auth/guards";
import { resolveClientIp } from "@/lib/net/client-ip";
import { checkSensitiveRateLimit } from "@/server/middlewares/rate-limit";

import type { ActionResult } from "./action-result";
import { toStableErrorCode } from "./email-support";

/**
 * 邮件管理统一守卫：管理员 → 强制 2FA → 可选敏感操作限流。
 *
 * - 2FA 与 oRPC `assertTwoFactorEnrollment` 同策略（管理面开启强制 2FA 后，
 *   未绑定用户不得执行邮件配置变更 / 测试发送）。
 * - 敏感操作 3 次/10s（按 IP），防止 SMTP 枚举与邮件轰炸；错误形状保持 ActionResult。
 */
export async function guardAdminAction(
  options: { sensitive?: boolean } = {},
): Promise<AdminSessionResult> {
  const guard = await requireAdminWithSession();
  if (!guard.ok) return guard;

  const { isTwoFactorRequired, isUserTwoFactorEnabled } =
    await import("@/lib/auth/two-factor-policy");
  if ((await isTwoFactorRequired()) && !(await isUserTwoFactorEnabled(guard.session.user.id))) {
    return { ok: false, error: { code: "FORBIDDEN", message: "请先启用两步验证" } };
  }

  if (options.sensitive) {
    try {
      const requestHeaders = await headers();
      await checkSensitiveRateLimit(resolveClientIp(requestHeaders) ?? "unknown");
    } catch {
      return { ok: false, error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" } };
    }
  }

  return guard;
}

/**
 * 统一守卫 + 异常塌缩包装。
 *
 * @param operation - 已通过守卫后执行的操作
 * @param options - 是否按敏感操作限流
 * @returns 成功/失败信封
 */
export async function withAdmin<T>(
  operation: () => Promise<T>,
  options: { sensitive?: boolean } = {},
): Promise<ActionResult<T>> {
  const guard = await guardAdminAction(options);
  if (!guard.ok) return guard;

  try {
    return { ok: true, data: await operation() };
  } catch (error) {
    return { ok: false, error: { code: toStableErrorCode(error), message: "邮件操作失败" } };
  }
}
