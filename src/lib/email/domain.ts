export const emailManagementSourceValues = ["better_auth", "casdoor"] as const;
export type EmailManagementSource = (typeof emailManagementSourceValues)[number];

export const emailDeliverySourceValues = ["better_auth", "casdoor", "admin"] as const;
export type EmailDeliverySource = (typeof emailDeliverySourceValues)[number];

export const emailDeliveryStatusValues = ["accepted", "failed", "skipped"] as const;
export type EmailDeliveryStatus = (typeof emailDeliveryStatusValues)[number];

export const emailScenarioKeyValues = [
  "email_verification",
  "password_reset",
  "change_email_confirmation",
  "delete_account_verification",
  "password_changed",
  "email_changed",
  "magic_link",
  "email_otp",
  "organization_invitation",
  "new_device",
] as const;
export type EmailScenarioKey = (typeof emailScenarioKeyValues)[number];

export const authEmailEventScenarioValues = [
  "email_verification",
  "password_reset",
  "change_email_confirmation",
  "delete_account_verification",
  "password_changed",
  "email_changed",
  "magic_link",
  // emailOTP 插件（登录 / 邮箱验证 / 忘记密码 / 改邮箱）与 twoFactor 邮件因子共用：
  // 验证码经 outbox 入队，worker 落 `OtpEmail`（变量 `{ otp }`）
  "email_otp",
  "organization_invitation",
] as const satisfies readonly EmailScenarioKey[];
export type AuthEmailEventScenario = (typeof authEmailEventScenarioValues)[number];

export const emailTemplateKindValues = ["builtin", "custom"] as const;

export const emailTemplateComponentByScenario = {
  email_verification: "EmailVerificationEmail",
  password_reset: "ResetPasswordEmail",
  change_email_confirmation: "ChangeEmailConfirmationEmail",
  delete_account_verification: "DeleteAccountVerificationEmail",
  password_changed: "PasswordChangedEmail",
  email_changed: "EmailChangedEmail",
  magic_link: "MagicLinkEmail",
  email_otp: "OtpEmail",
  organization_invitation: "OrganizationInvitationEmail",
  new_device: "NewDeviceEmail",
} as const satisfies Record<EmailScenarioKey, string>;

export const requiredEmailTemplateVariables = {
  email_verification: ["url"],
  password_reset: ["url"],
  change_email_confirmation: ["url", "newEmail"],
  delete_account_verification: ["url"],
  password_changed: ["timestamp"],
  email_changed: ["oldEmail", "newEmail"],
  magic_link: ["url"],
  email_otp: ["otp"],
  organization_invitation: ["url", "organizationName"],
  new_device: ["timestamp", "ipAddress", "browser", "os"],
} as const satisfies Record<EmailScenarioKey, readonly string[]>;

/** 场景触发源可用性（A-65：管理端目录徽标的事实源，UI 不硬编码判断）。 */
export const emailScenarioTriggerStateValues = ["ready", "pending-server", "no-trigger"] as const;
export type EmailScenarioTriggerState = (typeof emailScenarioTriggerStateValues)[number];

/**
 * 各邮件场景的触发源状态。
 *
 * - `ready`：服务端触发链已接入（better-auth 事件即发）。
 * - `pending-server`：场景与模板契约已登记，待服务端触发链落地
 *   （`email_changed` 依赖 W1 `user.update` after 补发 + W6 DB CHECK 约束扩展）。
 * - `no-trigger`：无触发源（配置幻觉）——`new_device` 需新设备通知触发器；
 *   未接入前不得启用或测试发送。
 */
export const emailScenarioTriggerState = {
  email_verification: "ready",
  password_reset: "ready",
  change_email_confirmation: "ready",
  delete_account_verification: "ready",
  password_changed: "ready",
  email_changed: "pending-server",
  magic_link: "ready",
  // emailOTP 插件（`buildEmailOtpOptions`）经 outbox 入队，触发链已在服务端装配
  email_otp: "ready",
  organization_invitation: "ready",
  new_device: "no-trigger",
} as const satisfies Record<EmailScenarioKey, EmailScenarioTriggerState>;
