import { createAuthPlugin } from "@better-auth-ui/core";
import {
  emailOtpPlugin as coreEmailOtpPlugin,
  type EmailOtpPluginOptions,
} from "@better-auth-ui/core/plugins/email-otp";

import { ChangeEmailOtp } from "@/components/auth/email-otp/change-email-otp";
import { EmailOtp } from "@/components/auth/email-otp/email-otp";
import { EmailOtpButton } from "@/components/auth/email-otp/email-otp-button";
import { ForgotPasswordOtp } from "@/components/auth/email-otp/forgot-password-otp";
import { ResetPasswordOtp } from "@/components/auth/email-otp/reset-password-otp";
import { VerifyEmailOtp } from "@/components/auth/email-otp/verify-email-otp";

/**
 * 官方 email-otp UI 插件（服务端 `emailOTP` 的视图/按钮装配）。
 *
 * 各流程**逐项 opt-in**：开启某个视图而服务端未开对应选项时，用户会等一封
 * 永远不会到达的验证码（死通道）。因此本插件的开关必须与服务端
 * `buildEmailOtpOptions` 的装配面一一对应：
 *
 * | UI 开关 | 服务端对应选项 |
 * | --- | --- |
 * | `signIn` | 插件本体（`/email-otp/send-verification-otp` + `/sign-in/email-otp`） |
 * | `emailVerification` | `emailOTP({ overrideDefaultEmailVerification: true })` + `sendVerificationOnSignUp` |
 * | `passwordReset` | 插件本体（`request-password-reset` / `reset-password`） |
 * | `changeEmail` | `emailOTP({ changeEmail: { enabled: true } })` |
 *
 * @param options - 官方 `EmailOtpPluginOptions`（`otpLength` 须与
 *   `EMAIL_OTP_LENGTH` 一致，否则输入格数永远凑不满 6 位码）
 * @returns 已注册视图/按钮/回退的插件实例
 */
export const emailOtpPlugin = createAuthPlugin(
  coreEmailOtpPlugin.id,
  (options: EmailOtpPluginOptions = {}) => {
    const plugin = coreEmailOtpPlugin(options);

    return {
      ...plugin,
      authButtons: plugin.signIn ? [EmailOtpButton] : [],
      // Each flow is opt-in because it replaces a link-based view outright.
      // Turning one on without the matching server option would leave the
      // user waiting for a code that never arrives.
      views: {
        auth: {
          ...(plugin.signIn && { emailOtp: EmailOtp }),
          ...(plugin.emailVerification && { verifyEmail: VerifyEmailOtp }),
          ...(plugin.passwordReset && {
            forgotPassword: ForgotPasswordOtp,
            resetPassword: ResetPasswordOtp,
          }),
        },
      },
      // Conditional, not an override: when `emailAndPassword.enabled === false`
      // the `<Auth>` router renders this at `/auth/sign-in` instead of the
      // disabled password form.
      ...(plugin.signIn && {
        fallbackViews: { auth: { signIn: EmailOtp } },
      }),
      ...(plugin.changeEmail && {
        cardOverrides: { account: { changeEmail: ChangeEmailOtp } },
      }),
    };
  },
);
