/**
 * 系统设置分组字段表测试（A09 Tabs 独立表单）
 *
 * 验收标准：
 * - 站点/安全两组字段互不重叠且覆盖全量表单
 * - 组间改动互不污染脏状态
 * - 裁剪出的载荷只含本组字段
 */
import { describe, expect, it } from "bun:test";

import type { SystemSettingsForm } from "@/actions/system-settings";

import { GROUP_FIELDS, isGroupDirty, pickGroup } from "./settings-groups";

const FORM: SystemSettingsForm = {
  siteName: "Open Template",
  siteDescription: "",
  siteUrl: "",
  siteLogo: "",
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
  registrationIdentifier: "email",
  loginMethods: ["password"],
  securityCaptchaEnabled: false,
  securityCaptchaProvider: "cloudflare-turnstile",
  securityCaptchaSiteKey: "",
  securityCaptchaSecret: "",
  securityCaptchaSecretConfigured: false,
  securityCaptchaEndpoints: ["/sign-up/email", "/sign-in/email"],
};

describe("GROUP_FIELDS", () => {
  it("两组字段互不重叠且恰好覆盖全量表单", () => {
    const all = [...GROUP_FIELDS.site, ...GROUP_FIELDS.security];
    const formKeys = Object.keys(FORM) as (keyof SystemSettingsForm)[];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].toSorted()).toEqual([...formKeys].toSorted());
  });

  it("分组字段数量符合页面分组（站点 4 / 安全 27）", () => {
    expect(GROUP_FIELDS.site).toHaveLength(4);
    expect(GROUP_FIELDS.security).toHaveLength(27);
  });
});

describe("isGroupDirty", () => {
  it("值未变化时返回 false", () => {
    expect(isGroupDirty("site", FORM, FORM)).toBe(false);
    expect(isGroupDirty("security", FORM, FORM)).toBe(false);
  });

  it("本组字段变化返回 true", () => {
    expect(isGroupDirty("site", { ...FORM, siteName: "新名字" }, FORM)).toBe(true);
    expect(isGroupDirty("security", { ...FORM, securityMaxLoginAttempts: 9 }, FORM)).toBe(true);
  });

  it("其它组字段变化不影响本组脏状态（安全组变化不影响站点组）", () => {
    const changed = { ...FORM, securityMaxLoginAttempts: 9 };
    expect(isGroupDirty("site", changed, FORM)).toBe(false);
    expect(isGroupDirty("security", changed, FORM)).toBe(true);
  });

  it("数组字段按元素与顺序比较", () => {
    const reordered = { ...FORM, securityCaptchaEndpoints: ["/sign-in/email", "/sign-up/email"] };
    expect(isGroupDirty("security", reordered, FORM)).toBe(true);
    const same = { ...FORM, securityCaptchaEndpoints: ["/sign-up/email", "/sign-in/email"] };
    expect(isGroupDirty("security", same, FORM)).toBe(false);
  });
});

describe("pickGroup", () => {
  it("站点组只含 site.* 四个字段", () => {
    expect(pickGroup("site", FORM)).toEqual({
      siteName: "Open Template",
      siteDescription: "",
      siteUrl: "",
      siteLogo: "",
    });
  });

  it("安全组包含注册与人机验证字段且不带站点字段", () => {
    const payload = pickGroup("security", FORM);
    expect(Object.keys(payload)).toHaveLength(27);
    expect(payload.registrationIdentifier).toBe("email");
    expect(payload.securityCaptchaEndpoints).toEqual(["/sign-up/email", "/sign-in/email"]);
    expect("siteName" in payload).toBe(false);
  });
});
