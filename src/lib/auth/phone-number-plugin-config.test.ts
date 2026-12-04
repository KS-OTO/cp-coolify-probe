/**
 * phoneNumber 插件选项装配测试（依赖注入，不加载真实短信/DB 链路）。
 *
 * 覆盖：OTP 参数（6 位 / 300 秒 / 3 次）、注册开关 → requireVerification、
 * 手机号校验器、sendOTP 委托注入的发送闭包。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const {
  PHONE_OTP_ALLOWED_ATTEMPTS,
  PHONE_OTP_EXPIRES_IN_SECONDS,
  PHONE_OTP_LENGTH,
  buildPhoneNumberOptions,
  resolveRequireVerification,
} = await import("./phone-number-plugin-config");

describe("常量", () => {
  it("官方插件参数固定（6 位 / 300 秒 / 3 次）", () => {
    expect(PHONE_OTP_LENGTH).toBe(6);
    expect(PHONE_OTP_EXPIRES_IN_SECONDS).toBe(300);
    expect(PHONE_OTP_ALLOWED_ATTEMPTS).toBe(3);
  });
});

describe("resolveRequireVerification", () => {
  it("注册开放 → false（产品默认）", () => {
    expect(resolveRequireVerification(true)).toBe(false);
  });

  it("注册关闭 → true（收紧手机号登录通道）", () => {
    expect(resolveRequireVerification(false)).toBe(true);
  });
});

describe("buildPhoneNumberOptions", () => {
  /** 注入发送闭包 */
  function makeOptions(allowRegistration: boolean, sendOtp = mock(async () => {})) {
    return {
      sendOtp,
      options: buildPhoneNumberOptions({
        sendOtp,
        readAllowRegistration: async () => allowRegistration,
      }),
    };
  }

  it("装配官方 OTP 参数（注册开放期不要求先验证）", async () => {
    const { options } = makeOptions(true);
    const resolved = await options;
    expect(resolved.otpLength).toBe(6);
    expect(resolved.expiresIn).toBe(300);
    expect(resolved.allowedAttempts).toBe(3);
    expect(resolved.requireVerification).toBe(false);
  });

  it("注册关闭 → requireVerification=true", async () => {
    const { options } = makeOptions(false);
    await expect((await options).requireVerification).toBe(true);
  });

  it("sendOTP 委托注入闭包（号码/验证码原样透传）", async () => {
    const { sendOtp, options } = makeOptions(true);
    await (await options).sendOTP({ phoneNumber: "18228523819", code: "123456" });
    expect(sendOtp).toHaveBeenCalledWith({ phoneNumber: "18228523819", code: "123456" });
  });

  it("sendPasswordResetOTP 与绑定验证码共用注入发送闭包", async () => {
    const { sendOtp, options } = makeOptions(true);
    await (await options).sendPasswordResetOTP({ phoneNumber: "18228523819", code: "654321" });
    expect(sendOtp).toHaveBeenCalledWith({ phoneNumber: "18228523819", code: "654321" });
  });

  it("phoneNumberValidator 只接受规范化大陆手机号", async () => {
    const validator = await (await makeOptions(true).options).phoneNumberValidator;
    expect(validator).toBeDefined();
    expect(await validator!("18228523819")).toBe(true);
    expect(await validator!("+86 182 2852 3819")).toBe(true);
    expect(await validator!("12345")).toBe(false);
    expect(await validator!("85212345678")).toBe(false);
  });

  it("每次装配都读取一次注册开关（配置变更无需重建实例）", async () => {
    const readAllowRegistration = mock(async () => true);
    await buildPhoneNumberOptions({ sendOtp: async () => {}, readAllowRegistration });
    await buildPhoneNumberOptions({ sendOtp: async () => {}, readAllowRegistration });
    expect(readAllowRegistration).toHaveBeenCalledTimes(2);
  });
});
