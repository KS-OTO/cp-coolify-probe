/**
 * 邮件 Server Action 共享错误形状与稳定错误码映射。
 *
 * @remarks 非 `"use server"` 模块：供多个 action 文件复用，避免重复定义；
 * 认证守卫见 `email-guard.ts`（避免纯映射测试连带认证/数据库依赖）。
 */
import type { ActionResult } from "./action-result";

/** 参数校验失败的标准返回。 */
export const invalid = (): ActionResult<never> => ({
  ok: false,
  error: { code: "VALIDATION_ERROR", message: "参数无效" },
});

/** 允许透传给客户端的稳定错误码（未命中塌缩为 EMAIL_OPERATION_FAILED）。 */
export const STABLE_ERROR_CODES: Record<string, true> = {
  CONFLICT: true,
  EMAIL_OPERATION_FAILED: true,
  EMAIL_PROVIDER_NOT_FOUND: true,
  EMAIL_CREDENTIAL_DECRYPT_FAILED: true,
  EMAIL_SCENARIO_NOT_FOUND: true,
  NO_ACTIVE_PROVIDER: true,
  ALL_ROUTES_EXHAUSTED: true,
  DAILY_QUOTA_EXHAUSTED: true,
  PRIORITY_CONFLICT: true,
  PROVIDER_IN_USE: true,
  PROVIDER_DUPLICATED: true,
  SCENARIO_DISABLED: true,
  SOURCE_NOT_AVAILABLE: true,
  SMTP_AUTH_FAILED: true,
  SMTP_CONNECT_FAILED: true,
  SMTP_DNS_FAILED: true,
  SMTP_RECIPIENT_REJECTED: true,
  SMTP_SEND_FAILED: true,
  SMTP_TLS_FAILED: true,
  TEMPLATE_NOT_FOUND: true,
  TEMPLATE_VARIABLES_INVALID: true,
  RENDER_FAILED: true,
};

/**
 * 异常 → 稳定错误码（白名单外统一塌缩，绝不透传第三方原文）。
 *
 * @param error - 捕获的异常
 * @returns 稳定错误码
 */
export function toStableErrorCode(error: unknown): string {
  const code = error instanceof Error ? error.message : "EMAIL_OPERATION_FAILED";
  return STABLE_ERROR_CODES[code] ? code : "EMAIL_OPERATION_FAILED";
}
