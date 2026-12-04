import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const getSetting = mock(async (_key: string): Promise<unknown> => null);
mock.module("@/data/system-settings", () => ({ getSetting }));

const { assertLoginMethodAllowed } = await import("./login-method-guard");

beforeEach(() => {
  getSetting.mockReset();
  getSetting.mockResolvedValue(null);
});

describe("login-method-guard", () => {
  it("登录方式全部启用时放行", async () => {
    getSetting.mockResolvedValueOnce('["password","magic_link","email_otp"]');
    await expect(assertLoginMethodAllowed({ path: "/sign-in/email" })).resolves.toBeUndefined();
  });

  it("关闭的方式抛出 LOGIN_METHOD_DISABLED", async () => {
    getSetting.mockResolvedValueOnce('["magic_link"]');
    await expect(assertLoginMethodAllowed({ path: "/sign-in/email" })).rejects.toMatchObject({
      body: { code: "LOGIN_METHOD_DISABLED" },
    });
  });

  it("OTP 端点只在 type=sign-in 时拦截", async () => {
    getSetting.mockResolvedValueOnce('["magic_link"]');
    await expect(
      assertLoginMethodAllowed({
        path: "/email-otp/send-verification-otp",
        body: { type: "sign-in" },
      }),
    ).rejects.toMatchObject({ body: { code: "LOGIN_METHOD_DISABLED" } });
    getSetting.mockResolvedValueOnce('["magic_link"]');
    await expect(
      assertLoginMethodAllowed({
        path: "/email-otp/send-verification-otp",
        body: { type: "email-verification" },
      }),
    ).resolves.toBeUndefined();
  });

  it("非登录端点与非登录路径直接放行", async () => {
    await expect(assertLoginMethodAllowed({})).resolves.toBeUndefined();
    await expect(assertLoginMethodAllowed({ path: "/get-session" })).resolves.toBeUndefined();
    expect(getSetting).not.toHaveBeenCalled();
  });
});
