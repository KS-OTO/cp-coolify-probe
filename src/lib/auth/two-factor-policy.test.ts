/**
 * 强制 2FA 策略测试：设置读取、用户绑定状态、页面重定向矩阵。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockGetSetting = mock(async (_key: string): Promise<string | null> => null);
mock.module("@/data/system-settings", () => ({ getSetting: mockGetSetting }));

const mockRows: Array<{ enabled: boolean }> = [];
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => mockRows }),
      }),
    }),
  },
}));

const {
  clearTwoFactorPolicyCache,
  isTwoFactorEnrollmentAllowedPath,
  isTwoFactorRequired,
  isUserTwoFactorEnabled,
  resolveTwoFactorEnrollmentGate,
} = await import("./two-factor-policy");

beforeEach(() => {
  clearTwoFactorPolicyCache();
  mockGetSetting.mockReset();
  mockGetSetting.mockResolvedValue(null);
  mockRows.length = 0;
});

describe("isTwoFactorRequired", () => {
  it("仅 security.2fa_required=true 为开启", async () => {
    mockGetSetting.mockResolvedValue("true");
    expect(await isTwoFactorRequired()).toBe(true);
  });

  it("缺失/false/DB 异常 → 关闭（不阻断登录）", async () => {
    expect(await isTwoFactorRequired()).toBe(false);
    mockGetSetting.mockResolvedValue("false");
    clearTwoFactorPolicyCache();
    expect(await isTwoFactorRequired()).toBe(false);
    mockGetSetting.mockRejectedValueOnce(new Error("db down"));
    clearTwoFactorPolicyCache();
    expect(await isTwoFactorRequired()).toBe(false);
  });

  it("缓存生效，清除后重新读取", async () => {
    mockGetSetting.mockResolvedValue("true");
    expect(await isTwoFactorRequired()).toBe(true);
    expect(await isTwoFactorRequired()).toBe(true);
    expect(mockGetSetting).toHaveBeenCalledTimes(1);
    clearTwoFactorPolicyCache();
    expect(await isTwoFactorRequired()).toBe(true);
    expect(mockGetSetting).toHaveBeenCalledTimes(2);
  });
});

describe("isUserTwoFactorEnabled", () => {
  it("读取 users.two_factor_enabled", async () => {
    mockRows.push({ enabled: true });
    expect(await isUserTwoFactorEnabled("u1")).toBe(true);
  });

  it("无行/异常 → false", async () => {
    expect(await isUserTwoFactorEnabled("missing")).toBe(false);
  });
});

describe("isTwoFactorEnrollmentAllowedPath", () => {
  it("仅 /profile 及其子路径豁免，忽略 query", () => {
    expect(isTwoFactorEnrollmentAllowedPath("/profile")).toBe(true);
    expect(isTwoFactorEnrollmentAllowedPath("/profile?x=1")).toBe(true);
    expect(isTwoFactorEnrollmentAllowedPath("/profile/update")).toBe(true);
    expect(isTwoFactorEnrollmentAllowedPath("/notifications")).toBe(false);
    expect(isTwoFactorEnrollmentAllowedPath("/profilex")).toBe(false);
  });
});

describe("resolveTwoFactorEnrollmentGate", () => {
  const base = { signedIn: true, required: true, enabled: false, pathname: "/zh-CN/admin/users" };

  it("未登录/策略关闭/已绑定 → allow", () => {
    expect(resolveTwoFactorEnrollmentGate({ ...base, signedIn: false })).toEqual({ action: "allow" });
    expect(resolveTwoFactorEnrollmentGate({ ...base, required: false })).toEqual({ action: "allow" });
    expect(resolveTwoFactorEnrollmentGate({ ...base, enabled: true })).toEqual({ action: "allow" });
  });

  it("安全设置/登出/静态资产 → allow（避免重定向环）", () => {
    for (const pathname of [
      "/zh-CN/dashboard/settings/security",
      "/zh-HK/dashboard/settings/security?x=1",
      "/zh-CN/auth/sign-out",
      "/_next/static/chunk.js",
    ]) {
      expect(resolveTwoFactorEnrollmentGate({ ...base, pathname })).toEqual({ action: "allow" });
    }
  });

  it("其余页面 → locale 化安全设置 + two_factor=required", () => {
    expect(resolveTwoFactorEnrollmentGate(base)).toEqual({
      action: "redirect",
      to: "/zh-CN/dashboard/settings/security?two_factor=required",
    });
    expect(resolveTwoFactorEnrollmentGate({ ...base, pathname: "/dashboard", required: true })).toEqual({
      action: "redirect",
      to: "/dashboard/settings/security?two_factor=required",
    });
  });
});
