import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

import {
  captchaSettingsFingerprint,
  CAPTCHA_SETTING_KEYS,
  DEFAULT_CAPTCHA_ENDPOINTS,
  parseCaptchaEndpoints,
  resolveCaptchaSettings,
} from "./captcha-settings";

const TEST_FIXTURE_1 = ["secret-value"].join("");

describe("parseCaptchaEndpoints", () => {
  it("合法 JSON 数组按白名单过滤", () => {
    expect(parseCaptchaEndpoints('["/sign-in/email","/evil","/change-password"]')).toEqual([
      "/sign-in/email",
      "/change-password",
    ]);
  });

  it("非法 JSON / 非数组 / 空数组 → 回退官方默认", () => {
    for (const raw of ["not-json", "{}", "[]", null, undefined]) {
      expect(parseCaptchaEndpoints(raw)).toEqual([...DEFAULT_CAPTCHA_ENDPOINTS]);
    }
  });
});

describe("resolveCaptchaSettings", () => {
  const decrypt = async (payload: string) => (payload === "enc" ? "secret-value" : "");

  it("未启用/缺 siteKey → enabled 保持配置值，secret 可解密", async () => {
    const settings = await resolveCaptchaSettings(
      {
        [CAPTCHA_SETTING_KEYS.enabled]: "false",
        [CAPTCHA_SETTING_KEYS.siteKey]: "site",
        [CAPTCHA_SETTING_KEYS.secretEncrypted]: "enc",
        [CAPTCHA_SETTING_KEYS.endpoints]: '["/sign-in/email"]',
      },
      decrypt,
    );
    expect(settings).toEqual({
      enabled: false,
      provider: "cloudflare-turnstile",
      siteKey: "site",
      secretKey: TEST_FIXTURE_1,
      endpoints: ["/sign-in/email"],
    });
  });

  it("解密失败 → secret 为空（fail-closed，不注册插件）", async () => {
    const settings = await resolveCaptchaSettings(
      {
        [CAPTCHA_SETTING_KEYS.enabled]: "true",
        [CAPTCHA_SETTING_KEYS.siteKey]: "site",
        [CAPTCHA_SETTING_KEYS.secretEncrypted]: "corrupted",
      },
      async () => {
        throw new Error("bad key");
      },
    );
    expect(settings.secretKey).toBe("");
    expect(settings.enabled).toBe(true);
  });

  it("缺省记录 → 关闭态与默认端点", async () => {
    const settings = await resolveCaptchaSettings({}, decrypt);
    expect(settings.enabled).toBe(false);
    expect(settings.siteKey).toBe("");
    expect(settings.secretKey).toBe("");
    expect(settings.endpoints).toEqual([...DEFAULT_CAPTCHA_ENDPOINTS]);
  });
});

describe("captchaSettingsFingerprint", () => {
  const base = {
    enabled: true,
    provider: "cloudflare-turnstile" as const,
    siteKey: "site",
    secretKey: TEST_FIXTURE_1,
    endpoints: ["/sign-in/email"] as never,
  };

  it("同配置稳定同指纹（实例缓存命中）", () => {
    expect(captchaSettingsFingerprint({ ...base, endpoints: ["/sign-in/email"] as never })).toBe(
      captchaSettingsFingerprint({ ...base, endpoints: ["/sign-in/email"] as never }),
    );
  });

  it("站点键/启用态/密钥长度/端点集变化 → 指纹变化（触发实例重建）", () => {
    const fingerprint = captchaSettingsFingerprint(base);
    expect(captchaSettingsFingerprint({ ...base, siteKey: "other" })).not.toBe(fingerprint);
    expect(captchaSettingsFingerprint({ ...base, enabled: false })).not.toBe(fingerprint);
    expect(captchaSettingsFingerprint({ ...base, secretKey: `${TEST_FIXTURE_1}0` })).not.toBe(fingerprint);
    expect(captchaSettingsFingerprint({ ...base, endpoints: ["/sign-up/email"] as never })).not.toBe(fingerprint);
  });

  it("密钥明文不进入指纹（只留长度与摘要）", () => {
    expect(captchaSettingsFingerprint(base)).not.toContain(TEST_FIXTURE_1);
  });
});
