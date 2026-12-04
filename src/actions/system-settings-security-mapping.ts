import { CAPTCHA_SETTING_KEYS } from "@/lib/auth/captcha-config";
import { parseCaptchaEndpoints } from "@/lib/auth/captcha-settings";
import {
  LOGIN_METHODS_SETTING_KEY,
  parseLoginMethods,
  serializeLoginMethods,
} from "@/lib/auth/login-methods";

import type { SecuritySettingsForm } from "./system-settings";

/** 安全策略组存储键 */
const SECURITY_KEYS = {
  securityTwoFactorRequired: "security.2fa_required",
  securitySessionTimeoutMinutes: "security.session_timeout_minutes",
  securitySessionUpdateAgeMinutes: "security.session_update_age_minutes",
  securitySessionFreshMinutes: "security.session_fresh_minutes",
  securityMaxLoginAttempts: "security.max_login_attempts",
  securityLoginWindowMinutes: "security.login_window_minutes",
  securityPasswordMinLength: "security.password_min_length",
  securityPasswordMaxLength: "security.password_max_length",
  securityPasswordBreachCheck: "security.password_breach_check",
  securityRequireEmailVerification: "security.require_email_verification",
  securityAllowChangeEmail: "security.allow_change_email",
  securityAllowDeleteAccount: "security.allow_delete_account",
  securityTwoFactorEmailOtpEnabled: "security.2fa_email_otp_enabled",
  securityTwoFactorTrustedDeviceDays: "security.2fa_trusted_device_days",
  securityTwoFactorLockoutAttempts: "security.2fa_lockout_attempts",
  securityTwoFactorLockoutMinutes: "security.2fa_lockout_minutes",
  securityTwoFactorBackupCodes: "security.2fa_backup_codes",
  securityTwoFactorAllowPasswordless: "security.2fa_allow_passwordless",
} as const;

/** 注册设置存储键 */
const REGISTRATION_KEYS = {
  allowRegistration: "allow_registration",
  registrationIdentifier: "registration_identifier",
} as const;

const CAPTCHA_PROVIDER_KEY = "security.captcha.provider";

const SECURITY_DEFAULTS = {
  securitySessionTimeoutMinutes: 10080,
  securityMaxLoginAttempts: 5,
} as const;

/** 数字字符串转数值 */
function toInt(raw: string, fallback: number): number {
  if (raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** 注册标识容错 */
function toRegistrationIdentifier(raw: string | undefined): "email" | "username" {
  return raw === "username" ? "username" : "email";
}

function readIntSetting(record: Record<string, string>, key: string, fallback: number): number {
  return toInt(record[key] ?? "", fallback);
}

/** 布尔 → 存储值 */
function flag(value: boolean): string {
  return value ? "true" : "false";
}

/** 数字 → 存储值 */
function num(value: number): string {
  return String(value);
}

/** 安全组数值字段 */
function toSecurityNumbers(record: Record<string, string>) {
  return {
    securitySessionTimeoutMinutes: readIntSetting(
      record,
      SECURITY_KEYS.securitySessionTimeoutMinutes,
      SECURITY_DEFAULTS.securitySessionTimeoutMinutes,
    ),
    securitySessionUpdateAgeMinutes: readIntSetting(
      record,
      SECURITY_KEYS.securitySessionUpdateAgeMinutes,
      1440,
    ),
    securitySessionFreshMinutes: readIntSetting(
      record,
      SECURITY_KEYS.securitySessionFreshMinutes,
      15,
    ),
    securityMaxLoginAttempts: readIntSetting(
      record,
      SECURITY_KEYS.securityMaxLoginAttempts,
      SECURITY_DEFAULTS.securityMaxLoginAttempts,
    ),
    securityLoginWindowMinutes: readIntSetting(
      record,
      SECURITY_KEYS.securityLoginWindowMinutes,
      15,
    ),
    securityPasswordMinLength: readIntSetting(record, SECURITY_KEYS.securityPasswordMinLength, 8),
    securityPasswordMaxLength: readIntSetting(record, SECURITY_KEYS.securityPasswordMaxLength, 128),
    securityTwoFactorTrustedDeviceDays: readIntSetting(
      record,
      SECURITY_KEYS.securityTwoFactorTrustedDeviceDays,
      30,
    ),
    securityTwoFactorLockoutAttempts: readIntSetting(
      record,
      SECURITY_KEYS.securityTwoFactorLockoutAttempts,
      10,
    ),
    securityTwoFactorLockoutMinutes: readIntSetting(
      record,
      SECURITY_KEYS.securityTwoFactorLockoutMinutes,
      15,
    ),
    securityTwoFactorBackupCodes: readIntSetting(
      record,
      SECURITY_KEYS.securityTwoFactorBackupCodes,
      10,
    ),
  };
}

/** 键值表 → 安全组表单 */
export function toSecurityForm(record: Record<string, string>): SecuritySettingsForm {
  return {
    ...toSecurityNumbers(record),
    securityTwoFactorRequired: record[SECURITY_KEYS.securityTwoFactorRequired] === "true",
    securityPasswordBreachCheck: record[SECURITY_KEYS.securityPasswordBreachCheck] !== "false",
    securityRequireEmailVerification:
      record[SECURITY_KEYS.securityRequireEmailVerification] !== "false",
    securityAllowChangeEmail: record[SECURITY_KEYS.securityAllowChangeEmail] !== "false",
    securityAllowDeleteAccount: record[SECURITY_KEYS.securityAllowDeleteAccount] !== "false",
    securityTwoFactorEmailOtpEnabled:
      record[SECURITY_KEYS.securityTwoFactorEmailOtpEnabled] !== "false",
    securityTwoFactorAllowPasswordless:
      record[SECURITY_KEYS.securityTwoFactorAllowPasswordless] !== "false",
    securityCaptchaEnabled: record[CAPTCHA_SETTING_KEYS.enabled] === "true",
    securityCaptchaProvider: "cloudflare-turnstile",
    securityCaptchaSiteKey: record[CAPTCHA_SETTING_KEYS.siteKey] ?? "",
    securityCaptchaSecret: "",
    securityCaptchaSecretConfigured:
      record[CAPTCHA_SETTING_KEYS.secretConfigured] === "true" ||
      Boolean(record[CAPTCHA_SETTING_KEYS.secretEncrypted]),
    securityCaptchaEndpoints: parseCaptchaEndpoints(record[CAPTCHA_SETTING_KEYS.endpoints]),
    allowRegistration: record[REGISTRATION_KEYS.allowRegistration] !== "false",
    registrationIdentifier: toRegistrationIdentifier(
      record[REGISTRATION_KEYS.registrationIdentifier],
    ),
    loginMethods: parseLoginMethods(record[LOGIN_METHODS_SETTING_KEY]),
  };
}

/** 安全组表单 → 键值表 */
export function toSecurityRecord(form: SecuritySettingsForm): Record<string, string> {
  return {
    [SECURITY_KEYS.securityTwoFactorRequired]: flag(form.securityTwoFactorRequired),
    [SECURITY_KEYS.securitySessionTimeoutMinutes]: num(form.securitySessionTimeoutMinutes),
    [SECURITY_KEYS.securitySessionUpdateAgeMinutes]: num(form.securitySessionUpdateAgeMinutes),
    [SECURITY_KEYS.securitySessionFreshMinutes]: num(form.securitySessionFreshMinutes),
    [SECURITY_KEYS.securityMaxLoginAttempts]: num(form.securityMaxLoginAttempts),
    [SECURITY_KEYS.securityLoginWindowMinutes]: num(form.securityLoginWindowMinutes),
    [SECURITY_KEYS.securityPasswordMinLength]: num(form.securityPasswordMinLength),
    [SECURITY_KEYS.securityPasswordMaxLength]: num(form.securityPasswordMaxLength),
    [SECURITY_KEYS.securityPasswordBreachCheck]: flag(form.securityPasswordBreachCheck),
    [SECURITY_KEYS.securityRequireEmailVerification]: flag(form.securityRequireEmailVerification),
    [SECURITY_KEYS.securityAllowChangeEmail]: flag(form.securityAllowChangeEmail),
    [SECURITY_KEYS.securityAllowDeleteAccount]: flag(form.securityAllowDeleteAccount),
    [SECURITY_KEYS.securityTwoFactorEmailOtpEnabled]: flag(form.securityTwoFactorEmailOtpEnabled),
    [SECURITY_KEYS.securityTwoFactorTrustedDeviceDays]: num(
      form.securityTwoFactorTrustedDeviceDays,
    ),
    [SECURITY_KEYS.securityTwoFactorLockoutAttempts]: num(form.securityTwoFactorLockoutAttempts),
    [SECURITY_KEYS.securityTwoFactorLockoutMinutes]: num(form.securityTwoFactorLockoutMinutes),
    [SECURITY_KEYS.securityTwoFactorBackupCodes]: num(form.securityTwoFactorBackupCodes),
    [SECURITY_KEYS.securityTwoFactorAllowPasswordless]: flag(
      form.securityTwoFactorAllowPasswordless,
    ),
    [CAPTCHA_SETTING_KEYS.enabled]: flag(form.securityCaptchaEnabled),
    [CAPTCHA_PROVIDER_KEY]: form.securityCaptchaProvider,
    [CAPTCHA_SETTING_KEYS.siteKey]: form.securityCaptchaSiteKey,
    [CAPTCHA_SETTING_KEYS.endpoints]: JSON.stringify(form.securityCaptchaEndpoints),
    [REGISTRATION_KEYS.allowRegistration]: flag(form.allowRegistration),
    [REGISTRATION_KEYS.registrationIdentifier]: form.registrationIdentifier,
    [LOGIN_METHODS_SETTING_KEY]: serializeLoginMethods(form.loginMethods),
  };
}
