/**
 * 邮件模板本地化：语言归一化与场景文案覆盖。
 *
 * 覆盖用户故事：账号语言偏好为简体中文时，验证码邮件必须为中文；
 * `zh`/`zh-TW`/`en-US` 等未精确匹配的标记需归一到受支持语言；
 * 英文不维护副本（返回 `undefined` 交给组件内置默认值）。
 */
import { describe, expect, it } from "bun:test";

import { DEFAULT_EMAIL_LOCALE, EMAIL_LOCALE_VALUES, getEmailLocalization, resolveEmailLocale } from "./localization";

describe("resolveEmailLocale", () => {
  it("精确匹配受支持语言", () => {
    expect(resolveEmailLocale("zh-CN", "en")).toBe("zh-CN");
    expect(resolveEmailLocale("zh-HK", "en")).toBe("zh-HK");
    expect(resolveEmailLocale("en", "zh-CN")).toBe("en");
  });

  it("去除空白后再匹配", () => {
    expect(resolveEmailLocale("  en  ", "zh-CN")).toBe("en");
  });

  it("空值回落 fallback", () => {
    expect(resolveEmailLocale(null, "zh-CN")).toBe("zh-CN");
    expect(resolveEmailLocale(undefined, "zh-HK")).toBe("zh-HK");
    expect(resolveEmailLocale("", "en")).toBe("en");
  });

  it("zh 前缀归一：港澳台记繁体，其余记简体", () => {
    expect(resolveEmailLocale("zh", "en")).toBe("zh-CN");
    expect(resolveEmailLocale("zh-TW", "en")).toBe("zh-HK");
    expect(resolveEmailLocale("zh-hk", "en")).toBe("zh-HK");
    expect(resolveEmailLocale("zh-Hant", "en")).toBe("zh-CN");
  });

  it("en 前缀归一为 en；其他语言回落 fallback", () => {
    expect(resolveEmailLocale("en-US", "zh-CN")).toBe("en");
    expect(resolveEmailLocale("en-GB", "zh-CN")).toBe("en");
    expect(resolveEmailLocale("fr-FR", "zh-HK")).toBe("zh-HK");
  });
});

describe("getEmailLocalization", () => {
  it("英文返回 undefined（使用组件内置文案）", () => {
    expect(getEmailLocalization("email_otp", "en")).toBeUndefined();
  });

  it("简体中文返回 zh-CN 覆盖，覆盖全部场景", () => {
    for (const scenario of ["email_verification", "password_reset", "email_otp", "new_device"] as const) {
      const overrides = getEmailLocalization(scenario, "zh-CN");
      expect(overrides).toBeDefined();
      expect(Object.keys(overrides ?? {}).length).toBeGreaterThan(0);
    }
    expect(getEmailLocalization("email_otp", "zh-CN")?.VERIFY_YOUR_EMAIL).toBe("验证你的邮箱");
  });

  it("繁体中文返回 zh-HK 覆盖", () => {
    expect(getEmailLocalization("email_otp", "zh-HK")?.VERIFY_YOUR_EMAIL).toBe("驗證你的電郵");
  });

  it("默认语言为简体中文且属于受支持集合", () => {
    expect(DEFAULT_EMAIL_LOCALE).toBe("zh-CN");
    expect(EMAIL_LOCALE_VALUES).toContain(DEFAULT_EMAIL_LOCALE);
  });
});
