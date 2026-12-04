/**
 * better-auth 第二因子插件选项（issue #179 拆出，避免 plugins.ts 超行数门禁）。
 *
 * - issuer 使用站点名称，认证器条目可归属品牌；
 * - allowPasswordless=true：仅通行密钥/OAuth 账号也能启用/管理 2FA；
 *   better-auth 对存在密码的账号仍要求密码。
 */
import type { BetterAuthOptions } from "better-auth";

import { twoFactor } from "better-auth/plugins/two-factor";

import type { AuthEmailEventWriter } from "@/data/email";
import { createSendTwoFactorOTP } from "@/lib/auth/email-otp-config";
import { DEFAULT_AUTH_POLICY, type AuthPolicy } from "@/lib/auth/policy";
import { AUTH_TOKEN_TTL_MINUTES } from "@/lib/auth/token-ttl";

/** 纯选项解析（测试用；不构造插件） */
export function resolveTwoFactorPluginOptions(
  emailOutbox: AuthEmailEventWriter | undefined,
  otpEnabled: boolean,
  issuer: string,
  policy: AuthPolicy = DEFAULT_AUTH_POLICY,
) {
  return {
    issuer,
    allowPasswordless: policy.twoFactorAllowPasswordless,
    trustDeviceMaxAge: policy.twoFactorTrustedDeviceDays * 24 * 60 * 60,
    accountLockout: {
      enabled: true,
      maxFailedAttempts: policy.twoFactorLockoutAttempts,
      durationSeconds: policy.twoFactorLockoutMinutes * 60,
    },
    backupCodeOptions: { amount: policy.twoFactorBackupCodeCount },
    ...(emailOutbox && otpEnabled
      ? {
          otpOptions: {
            sendOTP: createSendTwoFactorOTP(emailOutbox),
            digits: 6,
            period: AUTH_TOKEN_TTL_MINUTES.emailOtp,
            allowedAttempts: 3,
            storeOTP: "hashed" as const,
          },
        }
      : {}),
  };
}

/**
 * 构造 second-factor 插件。
 *
 * @param emailOutbox - 认证邮件 outbox
 * @param otpEnabled - 邮件 OTP 因子是否可用
 * @param issuer - TOTP 发行方（站点名称）
 * @returns better-auth 插件实例
 */
export function buildTwoFactorPlugin(
  emailOutbox: AuthEmailEventWriter | undefined,
  otpEnabled: boolean,
  issuer: string,
  policy: AuthPolicy = DEFAULT_AUTH_POLICY,
): NonNullable<BetterAuthOptions["plugins"]>[number] {
  return twoFactor(resolveTwoFactorPluginOptions(emailOutbox, otpEnabled, issuer, policy));
}
