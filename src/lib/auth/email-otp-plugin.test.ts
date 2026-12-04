import { describe, expect, it } from "bun:test";

import { ChangeEmailOtp } from "@/components/auth/email-otp/change-email-otp";
import { EmailOtp } from "@/components/auth/email-otp/email-otp";
import { EmailOtpButton } from "@/components/auth/email-otp/email-otp-button";
import { ForgotPasswordOtp } from "@/components/auth/email-otp/forgot-password-otp";
import { ResetPasswordOtp } from "@/components/auth/email-otp/reset-password-otp";
import { VerifyEmailOtp } from "@/components/auth/email-otp/verify-email-otp";

import { emailOtpPlugin } from "./email-otp-plugin";

/**
 * emailOtp UI 插件工厂测试。
 *
 * 契约：`id` 对齐官方 `emailOtp`；每个流程**逐项 opt-in**
 * （开启即替换既有链接式视图），未开启的视图绝不注册；`signIn` 是
 * `fallbackViews`（仅密码关闭时接管 /auth/sign-in）而非覆盖。
 */
describe("emailOtpPlugin（工厂）", () => {
  it("id 为 core 的 emailOtp，默认 6 位码", () => {
    const plugin = emailOtpPlugin();
    expect(plugin.id).toBe("emailOtp");
    expect(plugin.otpLength).toBe(6);
  });

  it("默认 opt-in 面：仅 signIn（官方默认），不替换验证/重置/改邮箱视图", () => {
    const plugin = emailOtpPlugin();
    expect(plugin.signIn).toBe(true);
    expect(plugin.emailVerification).toBe(false);
    expect(plugin.passwordReset).toBe(false);
    expect(plugin.changeEmail).toBe(false);
    expect(plugin.views?.auth?.emailOtp).toBe(EmailOtp);
    expect(plugin.views?.auth?.verifyEmail).toBeUndefined();
    expect(plugin.views?.auth?.forgotPassword).toBeUndefined();
    expect(plugin.views?.auth?.resetPassword).toBeUndefined();
    expect(plugin.cardOverrides).toBeUndefined();
  });

  it("authButtons = [EmailOtpButton]（signIn 开启时）", () => {
    expect(emailOtpPlugin().authButtons).toEqual([EmailOtpButton]);
    expect(emailOtpPlugin({ signIn: false }).authButtons).toEqual([]);
  });

  it("signIn: false → 不注册 emailOtp 视图与 fallback", () => {
    const plugin = emailOtpPlugin({ signIn: false });
    expect(plugin.views?.auth?.emailOtp).toBeUndefined();
    expect(plugin.fallbackViews).toBeUndefined();
  });

  it("fallbackViews.auth.signIn = EmailOtp（条件回退而非覆盖）", () => {
    const plugin = emailOtpPlugin();
    expect(plugin.fallbackViews?.auth?.signIn).toBe(EmailOtp);
    // 不是覆盖：views.auth.signIn 不由本插件提供
    expect(plugin.views?.auth?.signIn).toBeUndefined();
  });

  it("emailVerification: true → 替换 verifyEmail 视图", () => {
    const plugin = emailOtpPlugin({ emailVerification: true });
    expect(plugin.views?.auth?.verifyEmail).toBe(VerifyEmailOtp);
  });

  it("passwordReset: true → 同时替换忘记密码与重置密码视图", () => {
    const plugin = emailOtpPlugin({ passwordReset: true });
    expect(plugin.views?.auth?.forgotPassword).toBe(ForgotPasswordOtp);
    expect(plugin.views?.auth?.resetPassword).toBe(ResetPasswordOtp);
  });

  it("changeEmail: true → cardOverrides.account.changeEmail 换码式卡片", () => {
    const plugin = emailOtpPlugin({ changeEmail: true });
    expect(plugin.cardOverrides?.account?.changeEmail).toBe(ChangeEmailOtp);
  });

  it("otpLength 可覆盖（校验码格数须与服务端 EMAIL_OTP_LENGTH 一致）", () => {
    expect(emailOtpPlugin({ otpLength: 8 }).otpLength).toBe(8);
  });

  it("视图路径段为 email-otp（路由白名单同源）", () => {
    expect(emailOtpPlugin().viewPaths?.auth?.emailOtp).toBe("email-otp");
  });

  it("localization 默认包含 emailOtp 文案，且可被覆盖", () => {
    expect(typeof emailOtpPlugin().localization.emailOtp).toBe("string");
    expect(emailOtpPlugin({ localization: { emailOtp: "邮箱验证码" } }).localization.emailOtp).toBe("邮箱验证码");
  });
});
