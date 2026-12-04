/**
 * 认证策略解析测试（issue #179）。
 *
 * 覆盖默认值、设置覆盖、范围夹取、新鲜度不超过有效期、数据库失败降级。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));
mock.module("server-only", () => ({}));
mock.module("@/data/system-settings", () => ({ getAllSettings: mockGetAllSettings }));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { DEFAULT_AUTH_POLICY, clearAuthPolicyCache, loadAuthPolicy, resolveAuthPolicy } = await import("./policy");

beforeEach(() => {
  clearAuthPolicyCache();
  mockGetAllSettings.mockReset();
  mockGetAllSettings.mockResolvedValue({});
});

describe("resolveAuthPolicy", () => {
  it("空键值表 → 默认策略（7 天 / 1 天 / 15 分钟 / 5 次 15 分钟）", () => {
    expect(resolveAuthPolicy({})).toEqual(DEFAULT_AUTH_POLICY);
  });

  it("读取系统设置并换算为秒", () => {
    const policy = resolveAuthPolicy({
      "security.session_timeout_minutes": "60",
      "security.session_update_age_minutes": "30",
      "security.session_fresh_minutes": "10",
      "security.max_login_attempts": "9",
      "security.login_window_minutes": "5",
      "security.password_min_length": "12",
      "security.password_max_length": "64",
      "security.password_breach_check": "false",
      "security.require_email_verification": "false",
      "security.allow_change_email": "false",
      "security.allow_delete_account": "false",
    });
    expect(policy).toEqual({
      sessionExpiresIn: 3600,
      sessionUpdateAge: 1800,
      sessionFreshAge: 600,
      loginWindow: 300,
      loginMax: 9,
      passwordMinLength: 12,
      passwordMaxLength: 64,
      passwordBreachCheck: false,
      requireEmailVerification: false,
      allowChangeEmail: false,
      allowDeleteAccount: false,
      twoFactorEmailOtp: true,
      twoFactorTrustedDeviceDays: 30,
      twoFactorLockoutAttempts: 10,
      twoFactorLockoutMinutes: 15,
      twoFactorBackupCodeCount: 10,
      twoFactorAllowPasswordless: true,
    });
  });

  it("越界值被钳制到安全范围", () => {
    const policy = resolveAuthPolicy({
      "security.session_timeout_minutes": "1",
      "security.session_fresh_minutes": "999999",
      "security.login_window_minutes": "0",
      "security.max_login_attempts": "999",
      "security.password_min_length": "1",
      "security.password_max_length": "9999",
    });
    expect(policy.sessionExpiresIn).toBe(5 * 60);
    expect(policy.sessionFreshAge).toBe(5 * 60);
    expect(policy.loginWindow).toBe(5 * 60);
    expect(policy.loginMax).toBe(100);
    expect(policy.passwordMinLength).toBe(8);
    expect(policy.passwordMaxLength).toBe(128);
  });

  it("新鲜度不得超过会话绝对有效期", () => {
    const policy = resolveAuthPolicy({
      "security.session_timeout_minutes": "30",
      "security.session_fresh_minutes": "120",
    });
    expect(policy.sessionFreshAge).toBe(30 * 60);
  });

  it("非法数值/布尔回退默认值", () => {
    const policy = resolveAuthPolicy({
      "security.session_timeout_minutes": "abc",
      "security.password_breach_check": "yes",
    });
    expect(policy.sessionExpiresIn).toBe(DEFAULT_AUTH_POLICY.sessionExpiresIn);
    expect(policy.passwordBreachCheck).toBe(true);
  });
});

describe("loadAuthPolicy", () => {
  it("读取数据库设置", async () => {
    mockGetAllSettings.mockResolvedValue({ "security.session_timeout_minutes": "120" });
    await expect(loadAuthPolicy()).resolves.toMatchObject({ sessionExpiresIn: 7200 });
  });

  it("数据库失败 → 默认策略（不阻断认证实例构建）", async () => {
    mockGetAllSettings.mockRejectedValue(new Error("db down"));
    await expect(loadAuthPolicy()).resolves.toEqual(DEFAULT_AUTH_POLICY);
  });

  it("5s 内复用快照，避免每请求全表查询", async () => {
    mockGetAllSettings.mockResolvedValue({ "security.session_timeout_minutes": "120" });
    await loadAuthPolicy();
    await loadAuthPolicy();
    expect(mockGetAllSettings).toHaveBeenCalledTimes(1);
    clearAuthPolicyCache();
    await loadAuthPolicy();
    expect(mockGetAllSettings).toHaveBeenCalledTimes(2);
  });
});
