/**
 * emailOTP 服务端选项构建测试。
 *
 * 覆盖用户故事：验证码必须经**既有 outbox** 投递（不新建 SMTP 通道），
 * 场景固定为 `email_otp`、变量只带 `{ otp }`，且长度/有效期/尝试次数与
 * UI 插件、邮件正文同源。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const getUserLocaleByEmail = mock(async (_email: string): Promise<string | null> => null);
mock.module("@/data/email", () => ({ getUserLocaleByEmail }));

const {
  buildEmailOtpOptions,
  createSendTwoFactorOTP,
  createSendVerificationOTP,
  EMAIL_OTP_ALLOWED_ATTEMPTS,
  EMAIL_OTP_EXPIRES_IN_SECONDS,
  EMAIL_OTP_LENGTH,
} = await import("./email-otp-config");
const { AUTH_TOKEN_TTL_MINUTES } = await import("./token-ttl");

/** outbox 入参的测试视图（只断言本用例关心的字段） */
type EnqueuedOtp = {
  source: string;
  scenario: string;
  recipient: string;
  locale?: string;
  variables: Record<string, unknown>;
};

/** 记录入队调用的 outbox 桩 */
function createOutbox() {
  const calls: EnqueuedOtp[] = [];
  const insert = mock(async (input: EnqueuedOtp) => {
    calls.push(input);
    return { id: "evt_1" };
  });
  return { calls, insert };
}

beforeEach(() => {
  getUserLocaleByEmail.mockReset();
  getUserLocaleByEmail.mockResolvedValue(null);
});

describe("buildEmailOtpOptions（插件选项）", () => {
  it("6 位码 / 5 分钟 / 3 次尝试，且哈希存储", () => {
    const options = buildEmailOtpOptions(createOutbox());
    expect(options.otpLength).toBe(EMAIL_OTP_LENGTH);
    expect(options.otpLength).toBe(6);
    expect(options.expiresIn).toBe(EMAIL_OTP_EXPIRES_IN_SECONDS);
    expect(options.expiresIn).toBe(AUTH_TOKEN_TTL_MINUTES.emailOtp * 60);
    expect(options.expiresIn).toBe(300);
    expect(options.allowedAttempts).toBe(EMAIL_OTP_ALLOWED_ATTEMPTS);
    expect(options.allowedAttempts).toBe(3);
    expect(options.storeOTP).toBe("hashed");
  });

  it("不改变既有邮箱验证链接通道（不开启注册即发码）", () => {
    const options = buildEmailOtpOptions(createOutbox());
    expect(options.sendVerificationOnSignUp).toBeUndefined();
    expect(options.overrideDefaultEmailVerification).toBeUndefined();
    expect(options.changeEmail).toBeUndefined();
  });
});

describe("sendVerificationOTP → outbox", () => {
  it("写入 email_otp 场景，变量只含 otp（type 不是模板变量）", async () => {
    const outbox = createOutbox();
    const send = createSendVerificationOTP(outbox);

    await send({ email: "user@example.com", otp: "123456", type: "sign-in" });

    expect(outbox.insert).toHaveBeenCalledTimes(1);
    expect(outbox.calls[0]).toEqual({
      source: "better_auth",
      scenario: "email_otp",
      recipient: "user@example.com",
      variables: { otp: "123456" },
    });
  });

  it("四类回调（登录/验证/重置/改邮箱）共用同一场景与模板", async () => {
    const outbox = createOutbox();
    const send = createSendVerificationOTP(outbox);

    for (const type of ["sign-in", "email-verification", "forget-password", "change-email"] as const) {
      await send({ email: "user@example.com", otp: "000000", type });
    }

    expect(outbox.insert).toHaveBeenCalledTimes(4);
    expect(outbox.calls.map((call) => call.scenario)).toEqual(["email_otp", "email_otp", "email_otp", "email_otp"]);
  });

  it("outbox 失败向上抛出（登录/注册流程据此返回错误，不静默吞码）", async () => {
    const send = createSendVerificationOTP({
      insert: mock(async () => {
        throw new Error("outbox down");
      }),
    });

    await expect(send({ email: "user@example.com", otp: "123456", type: "sign-in" })).rejects.toThrow("outbox down");
  });

  it("按收件人语言偏好写入 locale", async () => {
    getUserLocaleByEmail.mockResolvedValueOnce("zh-CN");
    const outbox = createOutbox();
    const send = createSendVerificationOTP(outbox);

    await send({ email: "user@example.com", otp: "123456", type: "sign-in" });

    expect(getUserLocaleByEmail).toHaveBeenCalledWith("user@example.com");
    expect(outbox.calls[0]).toEqual({
      source: "better_auth",
      scenario: "email_otp",
      recipient: "user@example.com",
      locale: "zh-CN",
      variables: { otp: "123456" },
    });
  });

  it("语言查询失败不影响发码，省略 locale 由默认语言回落", async () => {
    getUserLocaleByEmail.mockRejectedValueOnce(new Error("db down"));
    const outbox = createOutbox();
    const send = createSendVerificationOTP(outbox);

    await send({ email: "user@example.com", otp: "123456", type: "sign-in" });

    expect(outbox.insert).toHaveBeenCalledTimes(1);
    expect(outbox.calls[0]).not.toHaveProperty("locale");
  });
});

describe("createSendTwoFactorOTP（2FA 邮件因子）", () => {
  it("复用 email_otp 场景与模板，收件人为触发用户", async () => {
    const outbox = createOutbox();
    const send = createSendTwoFactorOTP(outbox);

    await send({
      // 只用到 email 字段；官方 UserWithTwoFactor 其余字段与本用例无关
      user: { email: "second@example.com" } as never,
      otp: "654321",
    });

    expect(outbox.calls[0]).toEqual({
      source: "better_auth",
      scenario: "email_otp",
      recipient: "second@example.com",
      variables: { otp: "654321" },
    });
  });

  it("用户对象带语言时透传为 locale", async () => {
    const outbox = createOutbox();
    const send = createSendTwoFactorOTP(outbox);

    await send({
      user: { email: "second@example.com", locale: "zh-HK" } as never,
      otp: "654321",
    });

    expect(outbox.calls[0]?.locale).toBe("zh-HK");
  });

  it("用户语言为空串时省略 locale", async () => {
    const outbox = createOutbox();
    const send = createSendTwoFactorOTP(outbox);

    await send({
      user: { email: "second@example.com", locale: "" } as never,
      otp: "654321",
    });

    expect(outbox.calls[0]).not.toHaveProperty("locale");
  });
});
