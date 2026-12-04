import { beforeEach, describe, expect, it, mock } from "bun:test";

/**
 * A-05（P0）2FA 通道阻断守卫测试。
 *
 * 官方 two-factor matcher 只覆盖密码登录端点；本守卫是 magic-link 验证与
 * OAuth 回调建会话的唯一阻断点，必须锁死三类行为：
 * - 未开 2FA / 非阻断通道 → 零 DB 查询放行（不引入额外成本）
 * - 已开 2FA + 阻断通道 → 拒绝（可识别错误码 + 审计归因）
 * - 审计写入失败 → 仍拒绝（fail-closed）
 */
const limitMock = mock(async (): Promise<Array<{ twoFactorEnabled: boolean; email: string | null }>> => []);
const whereMock = mock(() => ({ limit: limitMock }));
const fromMock = mock(() => ({ where: whereMock }));
const selectMock = mock(() => ({ from: fromMock }));

mock.module("@/db", () => ({
  db: { select: selectMock },
}));
mock.module("@/db/schema", () => ({
  users: { twoFactorEnabled: "twoFactorEnabled", email: "email", id: "id" },
}));
mock.module("drizzle-orm", () => ({ eq: mock(() => "eq-cond") }));

const insertLoginLogMock = mock(async (_input: unknown) => {});
const observeAuditWriteFailureMock = mock((_key: unknown, _error: unknown) => {});
mock.module("@/data/audit-logs", () => ({
  insertLoginLog: insertLoginLogMock,
  observeAuditWriteFailure: observeAuditWriteFailureMock,
}));

const { buildTwoFactorChannelGuardBefore } = await import("./two-factor-channel-guard");

/** 构造守卫上下文（better-auth 1.7.14 databaseHooks 形状：path + request） */
function makeContext(path: string, url = "https://app.test/api/auth/whatever") {
  return {
    path,
    request: new Request(url, { headers: { "user-agent": "test-agent", "x-forwarded-for": "203.0.113.9" } }),
  };
}

/** 断言拒绝错误携带可识别 code（APIError.body.code） */
async function expectRejection(promise: Promise<void>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    const body = (error as { body?: { code?: string; message?: string } }).body;
    expect(body?.code).toBe(code);
    return;
  }
  throw new Error("预期拒绝，但守卫放行");
}

beforeEach(() => {
  limitMock.mockClear();
  selectMock.mockClear();
  insertLoginLogMock.mockClear();
  observeAuditWriteFailureMock.mockClear();
  limitMock.mockResolvedValue([]);
});

describe("buildTwoFactorChannelGuardBefore（A-05 2FA 通道阻断）", () => {
  it("非阻断通道（密码登录）→ 直接放行，零 DB 查询", async () => {
    const guard = buildTwoFactorChannelGuardBefore();
    await guard({ userId: "u1" }, makeContext("/sign-in/email"));
    expect(selectMock).not.toHaveBeenCalled();
    expect(insertLoginLogMock).not.toHaveBeenCalled();
  });

  it("未开 2FA 的账号经 magic-link 登录 → 放行（承诺只约束已启用者）", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: false, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await guard({ userId: "u1" }, makeContext("/magic-link/verify"));
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(insertLoginLogMock).not.toHaveBeenCalled();
  });

  it("DB 无行（用户已删）→ 视为未启用，放行交给后续链路", async () => {
    const guard = buildTwoFactorChannelGuardBefore();
    await guard({ userId: "ghost" }, makeContext("/magic-link/verify"));
    expect(insertLoginLogMock).not.toHaveBeenCalled();
  });

  it("已开 2FA + magic-link 验证 → 拒绝 TWO_FACTOR_REQUIRED 并写审计归因", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(guard({ userId: "u1" }, makeContext("/magic-link/verify")), "TWO_FACTOR_REQUIRED");
    expect(insertLoginLogMock).toHaveBeenCalledTimes(1);
    expect(insertLoginLogMock.mock.calls[0]?.[0]).toMatchObject({
      userId: "u1",
      email: "u@example.com",
      failReason: "MAGIC_LINK_2FA_BLOCKED",
      result: "error",
      userAgent: "test-agent",
    });
  });

  it("已开 2FA + OAuth 回调 → 拒绝且错误文案模糊（不泄露账号状态）", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    try {
      await guard({ userId: "u1" }, makeContext("/callback/casdoor"));
      throw new Error("预期拒绝，但守卫放行");
    } catch (error) {
      const body = (error as { body?: { code?: string; message?: string } }).body;
      expect(body?.code).toBe("TWO_FACTOR_REQUIRED");
      expect(body?.message).not.toContain("两步验证");
      expect(body?.message).not.toContain("2FA");
    }
    expect(insertLoginLogMock.mock.calls[0]?.[0]).toMatchObject({
      failReason: "OAUTH_2FA_BLOCKED",
    });
  });

  it("已开 2FA + email-OTP 登录 → 拒绝并写 EMAIL_OTP_2FA_BLOCKED", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(guard({ userId: "u1" }, makeContext("/sign-in/email-otp")), "TWO_FACTOR_REQUIRED");
    expect(insertLoginLogMock.mock.calls[0]?.[0]).toMatchObject({
      failReason: "EMAIL_OTP_2FA_BLOCKED",
    });
  });

  it.each([
    ["/passkey/verify-authentication", "PASSKEY_2FA_BLOCKED"],
    ["/verify-email", "EMAIL_VERIFICATION_2FA_BLOCKED"],
    ["/email-otp/verify-email", "EMAIL_VERIFICATION_2FA_BLOCKED"],
    ["/phone-number/verify", "PHONE_OTP_2FA_BLOCKED"],
    ["/sign-in/anonymous", "ANONYMOUS_2FA_BLOCKED"],
  ] as const)("已开 2FA + %s → 拒绝并写 %s", async (path, failReason) => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(guard({ userId: "u1" }, makeContext(path)), "TWO_FACTOR_REQUIRED");
    expect(insertLoginLogMock.mock.calls[0]?.[0]).toMatchObject({ failReason });
  });

  it("/sign-in/social 同样归入 OAuth 阻断面", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(guard({ userId: "u1" }, makeContext("/sign-in/social")), "TWO_FACTOR_REQUIRED");
  });

  it("path 缺失时经 request.url 回退识别阻断通道", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(
      guard({ userId: "u1" }, { request: new Request("https://app.test/api/auth/magic-link/verify") }),
      "TWO_FACTOR_REQUIRED",
    );
  });

  it.each([
    ["/api/auth/sign-in/email-otp", "EMAIL_OTP_2FA_BLOCKED"],
    ["/api/auth/phone-number/verify", "PHONE_OTP_2FA_BLOCKED"],
    ["/api/auth/passkey/verify-authentication", "PASSKEY_2FA_BLOCKED"],
    ["/api/auth/sign-in/anonymous", "ANONYMOUS_2FA_BLOCKED"],
    ["/api/auth/verify-email", "EMAIL_VERIFICATION_2FA_BLOCKED"],
  ] as const)("path 缺失时 request.url 回退也覆盖 %s", async (url, failReason) => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(
      guard({ userId: "u1" }, { request: new Request(`https://app.test${url}`) }),
      "TWO_FACTOR_REQUIRED",
    );
    expect(insertLoginLogMock.mock.calls[0]?.[0]).toMatchObject({ failReason });
  });

  it.each([
    ["/api/auth/sign-in/email-otp", "EMAIL_OTP_2FA_BLOCKED"],
    ["/api/auth/phone-number/verify", "PHONE_OTP_2FA_BLOCKED"],
    ["/api/auth/passkey/verify-authentication", "PASSKEY_2FA_BLOCKED"],
    ["/api/auth/sign-in/anonymous", "ANONYMOUS_2FA_BLOCKED"],
    ["/api/auth/verify-email", "EMAIL_VERIFICATION_2FA_BLOCKED"],
  ] as const)("path 缺失时 request.url 回退覆盖 %s", async (url, failReason) => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(
      guard({ userId: "u1" }, { request: new Request("https://app.test" + url) }),
      "TWO_FACTOR_REQUIRED",
    );
    expect(insertLoginLogMock.mock.calls[0]?.[0]).toMatchObject({ failReason });
  });

  it("审计写入失败 → 仍拒绝（fail-closed），并上报 observe 计数", async () => {
    limitMock.mockResolvedValueOnce([{ twoFactorEnabled: true, email: "u@example.com" }]);
    insertLoginLogMock.mockRejectedValueOnce(new Error("db down"));
    const guard = buildTwoFactorChannelGuardBefore();
    await expectRejection(guard({ userId: "u1" }, makeContext("/magic-link/verify")), "TWO_FACTOR_REQUIRED");
    expect(observeAuditWriteFailureMock).toHaveBeenCalledTimes(1);
  });
});
