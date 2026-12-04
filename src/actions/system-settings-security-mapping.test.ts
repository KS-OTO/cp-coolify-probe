import { describe, expect, it } from "bun:test";

import type { SecuritySettingsForm } from "./system-settings";
import { toSecurityForm, toSecurityRecord } from "./system-settings-security-mapping";

const form: SecuritySettingsForm = {
  securityTwoFactorRequired: true,
  securitySessionTimeoutMinutes: 10080,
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
  securityTwoFactorAllowPasswordless: false,
  securityCaptchaEnabled: false,
  securityCaptchaProvider: "cloudflare-turnstile",
  securityCaptchaSiteKey: "",
  securityCaptchaSecret: "",
  securityCaptchaSecretConfigured: false,
  securityCaptchaEndpoints: ["/sign-up/email"],
  allowRegistration: true,
  registrationIdentifier: "email",
  loginMethods: ["password"],
};

describe("system-settings-security-mapping", () => {
  it("表单与存储键往返保持安全策略值", () => {
    const record = toSecurityRecord(form);
    expect(record["allow_registration"]).toBe("true");
    expect(record["security.captcha.provider"]).toBe("cloudflare-turnstile");
    expect(toSecurityForm(record)).toEqual(form);
  });

  it("缺失键回退默认值", () => {
    const parsed = toSecurityForm({});
    expect(parsed.securitySessionTimeoutMinutes).toBe(10080);
    expect(parsed.securityMaxLoginAttempts).toBe(5);
    expect(parsed.securityPasswordBreachCheck).toBe(true);
  });
});
