/** 高风险管理员 Server Action 守卫：实时裁决、2FA 策略与敏感限流。 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

type AdminGuardMockResult =
  | { ok: true; session: { user: { id: string } } }
  | { ok: false; error: { code: "FORBIDDEN"; message: string } };

const requireAdminWithSession = mock(async (): Promise<AdminGuardMockResult> => ({
  ok: true,
  session: { user: { id: "admin-1" } },
}));
const isTwoFactorRequired = mock(async () => false);
const isUserTwoFactorEnabled = mock(async () => true);
const checkSensitiveRateLimit = mock(async () => undefined);
const resolveClientIp = mock(() => "203.0.113.9");
const requestHeaders = new Headers({ "x-forwarded-for": "203.0.113.9" });

mock.module("next/headers", () => ({ headers: async () => requestHeaders }));
mock.module("./guards", () => ({ requireAdminWithSession }));
mock.module("@/lib/auth/two-factor-policy", () => ({ isTwoFactorRequired, isUserTwoFactorEnabled }));
mock.module("@/server/middlewares/rate-limit", () => ({ checkSensitiveRateLimit }));
mock.module("@/lib/net/client-ip", () => ({ resolveClientIp }));

const { requireSensitiveAdmin } = await import("./admin-action-guard");

describe("requireSensitiveAdmin", () => {
  beforeEach(() => {
    requireAdminWithSession.mockClear();
    isTwoFactorRequired.mockClear();
    isUserTwoFactorEnabled.mockClear();
    checkSensitiveRateLimit.mockClear();
  });

  it("非管理员直接返回守卫错误，不再执行 2FA/限流", async () => {
    requireAdminWithSession.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "无权限" },
    });
    const result = await requireSensitiveAdmin();
    expect(result.ok).toBe(false);
    expect(checkSensitiveRateLimit).not.toHaveBeenCalled();
  });

  it("策略要求 2FA 但管理员未启用时拒绝", async () => {
    isTwoFactorRequired.mockResolvedValueOnce(true);
    isUserTwoFactorEnabled.mockResolvedValueOnce(false);
    const result = await requireSensitiveAdmin();
    expect(result).toEqual({ ok: false, error: { code: "FORBIDDEN", message: "请先启用两步验证" } });
    expect(checkSensitiveRateLimit).not.toHaveBeenCalled();
  });

  it("通过时返回请求头快照并按 IP 限流", async () => {
    const result = await requireSensitiveAdmin();
    expect(result.ok).toBe(true);
    expect(checkSensitiveRateLimit).toHaveBeenCalledWith("203.0.113.9");
    if (result.ok) expect(result.headers).toBeInstanceOf(Headers);
  });

  it("限流失败转换为 RATE_LIMITED", async () => {
    checkSensitiveRateLimit.mockRejectedValueOnce(new Error("too many"));
    const result = await requireSensitiveAdmin();
    expect(result).toEqual({
      ok: false,
      error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" },
    });
  });
});
