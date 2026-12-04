/**
 * 系统设置安全组测试夹具（system-settings.test / page.test 共用）。
 *
 * 避免两处 28 行同构对象触发 qlty similar-code。
 */
import type { LoginMethod } from "@/lib/auth/login-methods";

export const SECURITY_FORM_FIXTURE = {
  securityTwoFactorRequired: false,
  securitySessionTimeoutMinutes: 60,
  securitySessionUpdateAgeMinutes: 1440,
  securitySessionFreshMinutes: 15,
  securityMaxLoginAttempts: 5,
  securityLoginWindowMinutes: 15,
  securityPasswordMinLength: 8,
  securityPasswordMaxLength: 128,
  securityPasswordBreachCheck: true,
  securityRequireEmailVerification: true,
  securityAllowChangeEmail: true,
  securityAllowDeleteAccount: true,
  securityTwoFactorEmailOtpEnabled: true,
  securityTwoFactorTrustedDeviceDays: 30,
  securityTwoFactorLockoutAttempts: 10,
  securityTwoFactorLockoutMinutes: 15,
  securityTwoFactorBackupCodes: 10,
  securityTwoFactorAllowPasswordless: true,
  allowRegistration: true,
  registrationIdentifier: "email" as const,
  loginMethods: ["password"] as LoginMethod[],
  securityCaptchaEnabled: false,
  securityCaptchaProvider: "cloudflare-turnstile" as const,
  securityCaptchaSiteKey: "",
  securityCaptchaSecret: "",
  securityCaptchaSecretConfigured: false,
  securityCaptchaEndpoints: ["/sign-up/email", "/sign-in/email", "/request-password-reset"],
};
