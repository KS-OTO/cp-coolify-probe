/**
 * getAuthCapabilities（契约 3）单测：
 * - 三态：无密钥 / 有密钥无 better_auth SMTP / 齐备
 * - 60s TTL 缓存命中（第二次调用不再查库）
 * - DB 探测异常保守降级
 * - emailOutboxConfigured=false（装配面镜像字段全部关闭）
 *
 * @remarks "@/data/email" mock 注入；globalThis 探测缓存槽逐例清理。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["secret"].join("");

mock.module("server-only", () => ({}));

const mockHasGatewayRouteForSource = mock(async () => false);
mock.module("@/data/email-gateway", () => ({
  hasGatewayRouteForSource: mockHasGatewayRouteForSource,
}));

const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));
mock.module("@/data/system-settings", () => ({
  getAllSettings: mockGetAllSettings,
  getSetting: async (key: string) => (await mockGetAllSettings())[key] ?? null,
}));
mock.module("@/lib/email/crypto", () => ({
  decryptEmailSecret: async () => TEST_FIXTURE_1,
}));

const { getAuthCapabilities } = await import("./capabilities");
const { invalidateCaptchaSettingsCache } = await import("./captcha-settings");

const ORIG = { ...process.env };

function clearProbe() {
  (globalThis as Record<string, unknown>).__authEmailDeliveryReady = undefined;
}

beforeEach(() => {
  mockHasGatewayRouteForSource.mockReset();
  mockHasGatewayRouteForSource.mockResolvedValue(false);
  mockGetAllSettings.mockReset();
  mockGetAllSettings.mockResolvedValue({});
  clearProbe();
  invalidateCaptchaSettingsCache();
});

afterEach(() => {
  process.env = { ...ORIG };
  clearProbe();
});

describe("getAuthCapabilities", () => {
  it("无 EMAIL_CREDENTIALS_KEY：全部投递面 false（不查库）", async () => {
    delete process.env.EMAIL_CREDENTIALS_KEY;
    const caps = await getAuthCapabilities();
    expect(caps.emailDeliveryReady).toBe(false);
    expect(caps.magicLinkEnabled).toBe(false);
    // 投递不可用时服务端不再要求验证（并阻断注册），能力面如实镜像
    expect(caps.emailVerificationRequired).toBe(false);
    expect(mockHasGatewayRouteForSource).not.toHaveBeenCalled();
  });

  it("有密钥但无启用中的 better_auth SMTP：delivery false、验证要求保持装配镜像", async () => {
    process.env.EMAIL_CREDENTIALS_KEY = "k";
    const caps = await getAuthCapabilities();
    expect(caps.emailDeliveryReady).toBe(false);
    expect(caps.twoFactorMethods).toEqual(["totp"]);
    expect(caps.captchaReady).toBe(false);
    expect(caps.rememberMe).toBe(false);
  });

  it("密钥 + 启用 SMTP：投递面齐true；TTL 缓存命中不再查库", async () => {
    process.env.EMAIL_CREDENTIALS_KEY = "k";
    mockGetAllSettings.mockResolvedValue({
      "auth.login_methods": JSON.stringify(["password", "magic_link", "email_otp"]),
    });
    mockHasGatewayRouteForSource.mockResolvedValue(true);
    const caps = await getAuthCapabilities();
    expect(caps.emailDeliveryReady).toBe(true);
    expect(caps.magicLinkEnabled).toBe(true);
    expect(caps.emailOtpEnabled).toBe(true);
    await getAuthCapabilities();
    expect(mockHasGatewayRouteForSource).toHaveBeenCalledTimes(1); // 第二次走缓存
  });

  it("管理端未启用的登录方式即使可投递也不暴露；密码登录同步关闭", async () => {
    process.env.EMAIL_CREDENTIALS_KEY = "k";
    mockGetAllSettings.mockResolvedValue({
      "auth.login_methods": JSON.stringify(["magic_link"]),
      allow_registration: "false",
    });
    mockHasGatewayRouteForSource.mockResolvedValue(true);
    const caps = await getAuthCapabilities();
    expect(caps.loginMethods).toEqual(["magic_link"]);
    expect(caps.passwordLoginEnabled).toBe(false);
    expect(caps.magicLinkEnabled).toBe(true);
    expect(caps.emailOtpEnabled).toBe(false);
    expect(caps.allowRegistration).toBe(false);
  });

  it("DB 探测抛错 → 保守未就绪（永不抛）", async () => {
    process.env.EMAIL_CREDENTIALS_KEY = "k";
    mockHasGatewayRouteForSource.mockRejectedValue(new Error("db down"));
    const caps = await getAuthCapabilities();
    expect(caps.emailDeliveryReady).toBe(false);
  });

  it("captcha 能力以设置面为唯一事实源（不依赖本进程装配快照）", async () => {
    const captchaSettings = {
      "security.captcha.enabled": "true",
      "security.captcha.site_key": "site-key",
      "security.captcha.secret_encrypted": "enc",
      "security.captcha.endpoints": JSON.stringify(["/sign-in/email"]),
    };
    mockGetAllSettings.mockResolvedValue(captchaSettings);
    const ready = await getAuthCapabilities();
    expect(ready.captchaReady).toBe(true);
    expect(ready.captchaSiteKey).toBe("site-key");

    invalidateCaptchaSettingsCache();
    mockGetAllSettings.mockResolvedValue({});
    const off = await getAuthCapabilities();
    expect(off.captchaReady).toBe(false);
    expect(off.captchaSiteKey).toBe("");
  });

  it("emailOutboxConfigured=false：装配镜像字段全 false（未装配面如实反映）", async () => {
    process.env.EMAIL_CREDENTIALS_KEY = "k";
    const caps = await getAuthCapabilities({ emailOutboxConfigured: false });
    expect(caps.emailVerificationRequired).toBe(false);
    expect(caps.deleteVerificationEnabled).toBe(false);
    expect(caps.changeEmailEnabled).toBe(false);
    expect(caps.magicLinkEnabled).toBe(false);
    expect(caps.emailOtpEnabled).toBe(false);
  });
});

describe("invalidateEmailDeliveryReadyCache", () => {
  it("清除投递能力探测缓存", async () => {
    const { invalidateEmailDeliveryReadyCache } = await import("./capabilities");
    (globalThis as Record<string, unknown>).__authEmailDeliveryReady = {
      value: true,
      expiresAt: Date.now() + 60_000,
    };
    invalidateEmailDeliveryReadyCache();
    expect((globalThis as Record<string, unknown>).__authEmailDeliveryReady).toBeUndefined();
  });
});
