import { beforeEach, describe, expect, it, mock } from "bun:test";

const requireAdminWithSession = mock(async (): Promise<unknown> => ({
  ok: true,
  session: { user: { id: "admin-1" } },
}));
const isTwoFactorRequired = mock(async () => false);
const isUserTwoFactorEnabled = mock(async () => true);
const checkSensitiveRateLimit = mock(async () => undefined);

mock.module("@/lib/auth/guards", () => ({ requireAdminWithSession }));
mock.module("@/lib/auth/two-factor-policy", () => ({ isTwoFactorRequired, isUserTwoFactorEnabled }));
mock.module("@/server/middlewares/rate-limit", () => ({ checkSensitiveRateLimit }));
mock.module("@/lib/net/client-ip", () => ({ resolveClientIp: () => "1.2.3.4" }));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const { guardAdminAction, withAdmin } = await import("./email-guard");

beforeEach(() => {
  requireAdminWithSession.mockReset();
  requireAdminWithSession.mockResolvedValue({ ok: true, session: { user: { id: "admin-1" } } });
  isTwoFactorRequired.mockReset();
  isTwoFactorRequired.mockResolvedValue(false);
  isUserTwoFactorEnabled.mockReset();
  isUserTwoFactorEnabled.mockResolvedValue(true);
  checkSensitiveRateLimit.mockReset();
});

describe("guardAdminAction", () => {
  it("非管理员原样返回失败信封", async () => {
    const denied = { ok: false, error: { code: "FORBIDDEN", message: "无权限" } };
    requireAdminWithSession.mockResolvedValueOnce(denied);
    expect(await guardAdminAction()).toEqual(denied);
  });

  it("强制 2FA 未绑定返回 FORBIDDEN", async () => {
    isTwoFactorRequired.mockResolvedValueOnce(true);
    isUserTwoFactorEnabled.mockResolvedValueOnce(false);
    const result = await guardAdminAction();
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("FORBIDDEN");
  });

  it("敏感操作限流异常映射 RATE_LIMITED", async () => {
    checkSensitiveRateLimit.mockRejectedValueOnce(new Error("too many"));
    const result = await guardAdminAction({ sensitive: true });
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("RATE_LIMITED");
  });
});

describe("withAdmin", () => {
  it("操作异常塌缩为稳定错误码", async () => {
    const result = await withAdmin(async () => {
      throw new Error("EMAIL_PROVIDER_NOT_FOUND");
    });
    expect(result).toEqual({
      ok: false,
      error: { code: "EMAIL_PROVIDER_NOT_FOUND", message: "邮件操作失败" },
    });
  });

  it("守卫失败时不执行操作", async () => {
    requireAdminWithSession.mockResolvedValueOnce({ ok: false, error: { code: "FORBIDDEN", message: "x" } });
    const operation = mock(async () => 1);
    expect((await withAdmin(operation)).ok).toBe(false);
    expect(operation).not.toHaveBeenCalled();
  });
});
