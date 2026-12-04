import { describe, expect, it } from "bun:test";

import { DEFAULT_AUTH_POLICY } from "./policy";
import { resolveTwoFactorPluginOptions } from "./two-factor-server-options";

describe("resolveTwoFactorPluginOptions", () => {
  it("issuer 使用站点名称且允许无密码账号管理 2FA", () => {
    const options = resolveTwoFactorPluginOptions(undefined, false, "Acme");
    expect(options.issuer).toBe("Acme");
    expect(options.allowPasswordless).toBe(true);
    expect(options.trustDeviceMaxAge).toBe(30 * 24 * 60 * 60);
    expect(options.accountLockout).toEqual({
      enabled: true,
      maxFailedAttempts: 10,
      durationSeconds: 15 * 60,
    });
    expect(options.backupCodeOptions).toEqual({ amount: 10 });
    expect(options).not.toHaveProperty("otpOptions");
  });

  it("策略覆盖锁定/可信设备/备用码参数", () => {
    const options = resolveTwoFactorPluginOptions(undefined, false, "Acme", {
      ...DEFAULT_AUTH_POLICY,
      twoFactorLockoutAttempts: 5,
      twoFactorLockoutMinutes: 5,
      twoFactorTrustedDeviceDays: 0,
      twoFactorBackupCodeCount: 12,
      twoFactorAllowPasswordless: false,
    });
    expect(options.accountLockout).toEqual({
      enabled: true,
      maxFailedAttempts: 5,
      durationSeconds: 5 * 60,
    });
    expect(options.trustDeviceMaxAge).toBe(0);
    expect(options.backupCodeOptions).toEqual({ amount: 12 });
    expect(options.allowPasswordless).toBe(false);
  });

  it("邮件可投递时追加 OTP 因子选项", () => {
    const outbox = { insert: async () => ({ id: "x" }) };
    const options = resolveTwoFactorPluginOptions(outbox, true, "Acme");
    expect(options.otpOptions).toMatchObject({
      digits: 6,
      allowedAttempts: 3,
      storeOTP: "hashed",
    });
  });
});
