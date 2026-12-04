/**
 * 邮件 E2E 场景类型与白名单（从 email-harness 拆出，降低单文件复杂度）。
 *
 * @remarks 场景键与 `auth_email_events` 的 CHECK 白名单保持一致。
 */

/** 认证邮件场景键（auth_email_events CHECK 白名单子集） */
export type AuthEmailScenario =
  | "email_verification"
  | "password_reset"
  | "change_email_confirmation"
  | "delete_account_verification"
  | "password_changed"
  | "magic_link"
  | "organization_invitation"
  | "email_otp";

/** email_changed 无生产者（pending W1：sendUpdatedEmail 钩子未配置）——不启用不测试 */
export const E2E_EMAIL_SCENARIOS: readonly AuthEmailScenario[] = [
  "email_verification",
  "password_reset",
  "change_email_confirmation",
  "delete_account_verification",
  "password_changed",
  "magic_link",
  "organization_invitation",
  "email_otp",
];
