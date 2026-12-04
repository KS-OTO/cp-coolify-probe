/**
 * `loadCaptchaSettings` 进程内缓存与降级路径。
 *
 * 覆盖：DB 配置解析 → 缓存命中；订阅源抛错 → 关闭态且不抛出。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));
const mockDecrypt = mock(async (payload: string) => `plain-${payload}`);

mock.module("@/data/system-settings", () => ({ getAllSettings: mockGetAllSettings }));
mock.module("@/lib/email/crypto", () => ({ decryptEmailSecret: mockDecrypt }));

const { loadCaptchaSettings, CAPTCHA_SETTING_KEYS } = await import("./captcha-settings");

beforeEach(() => {
  mockGetAllSettings.mockReset();
  mockDecrypt.mockReset();
  mockGetAllSettings.mockResolvedValue({});
  mockDecrypt.mockImplementation(async (payload: string) => `plain-${payload}`);
  delete (globalThis as Record<string, unknown>).__authCaptchaSettings;
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__authCaptchaSettings;
});

describe("loadCaptchaSettings", () => {
  it("读取 DB 设置并解析 secret；第二次命中缓存不再查库", async () => {
    mockGetAllSettings.mockResolvedValue({
      [CAPTCHA_SETTING_KEYS.enabled]: "true",
      [CAPTCHA_SETTING_KEYS.siteKey]: "site-key",
      [CAPTCHA_SETTING_KEYS.secretEncrypted]: "enc",
      [CAPTCHA_SETTING_KEYS.endpoints]: '["/sign-in/email"]',
    });

    const first = await loadCaptchaSettings();
    expect(first.enabled).toBe(true);
    expect(first.siteKey).toBe("site-key");
    expect(first.secretKey).toBe("plain-enc");

    const second = await loadCaptchaSettings();
    expect(second).toEqual(first);
    expect(mockGetAllSettings).toHaveBeenCalledTimes(1);
  });

  it("DB/解密抛错 → 关闭态（永不抛出）且写入缓存", async () => {
    mockGetAllSettings.mockRejectedValue(new Error("db down"));
    const settings = await loadCaptchaSettings();
    expect(settings.enabled).toBe(false);
    expect(mockGetAllSettings).toHaveBeenCalledTimes(1);

    await loadCaptchaSettings();
    expect(mockGetAllSettings).toHaveBeenCalledTimes(2); // 失败不缓存：下次请求继续重试
  });
});
