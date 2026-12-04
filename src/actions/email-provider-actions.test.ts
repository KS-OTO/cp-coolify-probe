import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const requireAdminWithSession = mock(async () => ({
  ok: true as const,
  session: { user: { id: "admin", name: "Admin", email: "admin@example.com" } },
}));
mock.module("@/lib/auth/guards", () => ({ requireAdminWithSession }));
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: async () => false,
  isUserTwoFactorEnabled: async () => true,
}));
mock.module("@/server/middlewares/rate-limit", () => ({
  checkSensitiveRateLimit: async () => undefined,
}));
mock.module("@/lib/auth/instance-invalidate", () => ({ invalidateAuthInstanceCache: () => {} }));

const recordAudit = mock(async () => {});
mock.module("@/lib/audit", () => ({ recordAudit }));

const createEmailProvider = mock(async () => ({ id: "p1" }));
const updateEmailProvider = mock(async () => ({ id: "p1" }));
const deleteEmailProvider = mock(async () => undefined);
const setActiveEmailProvider = mock(async () => ({ id: "p1" }));
const getEmailProviderConnection = mock(async () => null as unknown);
mock.module("@/data/email", () => ({
  createEmailProvider,
  updateEmailProvider,
  deleteEmailProvider,
  setActiveEmailProvider,
  getEmailProviderConnection,
}));

const verifySmtpConnection = mock(async () => true);
mock.module("@/lib/email/smtp", () => ({ verifySmtpConnection }));

const {
  adminCreateEmailProvider,
  adminUpdateEmailProvider,
  adminSetActiveEmailProvider,
  adminDeleteEmailProvider,
  adminVerifyEmailProvider,
  adminVerifySavedEmailProvider,
} = await import("./email-provider-actions");

const providerInput = {
  sourceId: "better_auth",
  name: "Main",
  host: "smtp.example.com",
  port: 587,
  secure: false,
  username: "user",
  password: "secret",
  fromAddress: "a@example.com",
  fromName: "App",
};

beforeEach(() => {
  recordAudit.mockClear();
  verifySmtpConnection.mockClear();
  getEmailProviderConnection.mockReset();
});

describe("email-provider-actions", () => {
  it("创建：写审计并返回服务", async () => {
    const result = await adminCreateEmailProvider(providerInput);
    expect(result).toEqual({ ok: true, data: { id: "p1" } });
    expect(recordAudit).toHaveBeenCalledWith("CREATE", "email-provider", "p1", "创建 SMTP 服务");
  });

  it("创建：入参非法返回 VALIDATION_ERROR", async () => {
    expect(await adminCreateEmailProvider({})).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("更新：id 非法直接拒绝", async () => {
    expect(await adminUpdateEmailProvider("", providerInput)).toMatchObject({ ok: false });
  });

  it("激活：null 交由 DAL 判定（CONFLICT 透传稳定错误码）", async () => {
    setActiveEmailProvider.mockRejectedValueOnce(new Error("CONFLICT"));
    const result = await adminSetActiveEmailProvider(null);
    expect(result).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });

  it("删除：返回 deleted 标记", async () => {
    const parsedId = "p1";
    expect(await adminDeleteEmailProvider(parsedId)).toEqual({
      ok: true,
      data: { deleted: true },
    });
  });

  it("验证未保存配置：SMTP 错误映射稳定码", async () => {
    verifySmtpConnection.mockRejectedValueOnce(new Error("SMTP_AUTH_FAILED"));
    const result = await adminVerifyEmailProvider(providerInput);
    expect(result).toMatchObject({ ok: false, error: { code: "SMTP_AUTH_FAILED" } });
  });

  it("验证已保存配置：不存在返回 EMAIL_PROVIDER_NOT_FOUND", async () => {
    getEmailProviderConnection.mockResolvedValueOnce(null);
    const result = await adminVerifySavedEmailProvider("p1");
    expect(result).toMatchObject({ ok: false, error: { code: "EMAIL_PROVIDER_NOT_FOUND" } });
  });
});
