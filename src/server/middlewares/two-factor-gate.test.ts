/**
 * oRPC 强制 2FA 门禁测试：策略开关、豁免路径、用户绑定状态。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockRequired = mock(async () => false);
const mockEnabled = mock(async () => false);
const mockAllowed = mock((path: string) => path === "/profile" || path.startsWith("/profile/"));
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: mockRequired,
  isUserTwoFactorEnabled: mockEnabled,
  isTwoFactorEnrollmentAllowedPath: mockAllowed,
}));

const mockMeta = mock((): { path?: string } | undefined => undefined);
mock.module("@orpc/openapi", () => ({
  getOpenAPIMeta: () => mockMeta(),
}));

const { assertTwoFactorEnrollment } = await import("./two-factor-gate");

beforeEach(() => {
  mockRequired.mockReset();
  mockRequired.mockResolvedValue(false);
  mockEnabled.mockReset();
  mockEnabled.mockResolvedValue(false);
  mockMeta.mockReset();
});

describe("assertTwoFactorEnrollment", () => {
  it("策略关闭 → 直接放行（不查用户状态）", async () => {
    await expect(assertTwoFactorEnrollment("u1", {})).resolves.toBeUndefined();
    expect(mockEnabled).not.toHaveBeenCalled();
  });

  it("策略开启 + /profile → 放行", async () => {
    mockRequired.mockResolvedValue(true);
    mockMeta.mockReturnValue({ path: "/profile" });
    await expect(assertTwoFactorEnrollment("u1", {})).resolves.toBeUndefined();
  });

  it("策略开启 + 已绑定 → 放行", async () => {
    mockRequired.mockResolvedValue(true);
    mockMeta.mockReturnValue({ path: "/notifications" });
    mockEnabled.mockResolvedValue(true);
    await expect(assertTwoFactorEnrollment("u1", {})).resolves.toBeUndefined();
  });

  it("策略开启 + 未绑定 + 非豁免路径 → 403", async () => {
    mockRequired.mockResolvedValue(true);
    mockMeta.mockReturnValue({ path: "/notifications" });
    await expect(assertTwoFactorEnrollment("u1", {})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
