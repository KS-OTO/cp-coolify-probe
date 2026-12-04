/**
 * 官方 `emailOTP` 插件选项（服务端 `plugins.ts` 唯一来源）。
 *
 * 设计约束：
 * - **投递复用既有 outbox**：`sendVerificationOTP` 只把验证码写入
 *   `auth_email_events`（`scenario: "email_otp"`，变量 `{ otp }`），由
 *   `scripts/run-email-worker.ts` 走统一 SMTP/SMTP 配置与三语模板渲染。
 *   本模块**不**建 SMTP 连接、不读 SMTP 配置——与 magic-link / 邀请邮件同口径
 *   （死通道 / 重复实现 / 配置漂移三者皆不可接受）。
 * - **验证码同哈希存储**：`storeOTP: "hashed"`，与 magic-link 的
 *   `storeToken: "hashed"`、reset/verify 令牌同口径——明文落 verification 表时，
 *   DB 读权限或备份泄露即可直接完成登录/改密。
 * - **TTL 与邮件正文同源**：`expiresIn` 由 {@link AUTH_TOKEN_TTL_MINUTES}.emailOtp
 *   派生，`src/lib/email/templates.tsx` 的 `expirationMinutes` 读同一个键——
 *   正文写「5 分钟」而实际 10 分钟（或反之）会让用户按提示操作却遭遇「验证码失效」。
 * - `type`（`sign-in` / `email-verification` / `forget-password` / `change-email`）
 *   只是官方回调的分类标记，**不是**模板变量：`email_scenarios` 每场景单一模板，
 *   四类验证码共用 `OtpEmail` 与同一主题（按 type 分文案需要拆模板行，超出本轮范围）。
 *
 * @remarks 装配（`plugins.ts`，本轮不改共享文件）：
 * ```ts
 * ...(input.emailOutbox
 *   ? [emailOTP(buildEmailOtpOptions(input.emailOutbox))]
 *   : []),
 * ```
 */

import type { EmailOTPOptions } from "better-auth/plugins/email-otp";
import type { OTPOptions, UserWithTwoFactor } from "better-auth/plugins/two-factor";

import { getUserLocaleByEmail, type AuthEmailEventWriter } from "@/data/email";

import { AUTH_TOKEN_TTL_MINUTES } from "./token-ttl";

/** 验证码位数（服务端生成长度；UI 插件 `otpLength` 必须同值） */
export const EMAIL_OTP_LENGTH = 6;

/** 验证码有效期（秒）——与邮件正文「X 分钟后失效」同源 */
export const EMAIL_OTP_EXPIRES_IN_SECONDS = AUTH_TOKEN_TTL_MINUTES.emailOtp * 60;

/** 单个验证码允许的校验失败次数（超出即作废，防在线枚举 6 位码） */
export const EMAIL_OTP_ALLOWED_ATTEMPTS = 3;

/** outbox 写入通道（生产为 `createAuthEmailEventWriter` 产物或 `emailOutbox.insert`） */
export type EmailOtpOutbox = Pick<AuthEmailEventWriter, "insert">;

/**
 * 把一次性验证码写入 outbox（`email_otp` 场景）。
 *
 * @param outbox - 认证邮件 outbox 写入通道
 * @param recipient - 收件邮箱（明文；落库前由 outbox 加密）
 * @param otp - 验证码明文（仅存在于入队变量中，库内加密）
 * @returns 入队完成的 Promise
 */
async function enqueueOtp(
  outbox: EmailOtpOutbox,
  recipient: string,
  otp: string,
  locale?: string,
): Promise<void> {
  await outbox.insert({
    source: "better_auth",
    scenario: "email_otp",
    recipient,
    ...(locale ? { locale } : {}),
    variables: { otp },
  });
}

/**
 * 构造 email-otp 的 `sendVerificationOTP`（登录 / 邮箱验证 / 忘记密码 / 改邮箱共用）。
 *
 * @param outbox - 认证邮件 outbox 写入通道
 * @returns 官方 `EmailOTPOptions["sendVerificationOTP"]` 实现
 */
export function createSendVerificationOTP(
  outbox: EmailOtpOutbox,
): EmailOTPOptions["sendVerificationOTP"] {
  return async ({ email, otp }) => {
    // 官方回调仅给邮箱：按 users.locale 取收件人语言（缺失由邮件服务回落管理端默认语言）
    const locale = await getUserLocaleByEmail(email).catch(() => null);
    await enqueueOtp(outbox, email, otp, locale ?? undefined);
  };
}

/**
 * 构造 two-factor 邮件因子（`twoFactor({ otpOptions })`）的 `sendOTP`。
 *
 * 与 email-otp 插件共用同一 outbox 场景与模板——第二因子验证码同样是
 * 「一次性 6 位码」，单独建场景只会在管理端多出一行无差异配置。
 *
 * @param outbox - 认证邮件 outbox 写入通道
 * @returns 官方 `OTPOptions["sendOTP"]` 实现
 */
export function createSendTwoFactorOTP(outbox: EmailOtpOutbox): NonNullable<OTPOptions["sendOTP"]> {
  return async ({ user, otp }: { user: UserWithTwoFactor; otp: string }) => {
    const locale = (user as { locale?: unknown }).locale;
    await enqueueOtp(
      outbox,
      user.email,
      otp,
      typeof locale === "string" && locale.length > 0 ? locale : undefined,
    );
  };
}

/**
 * 构建 `emailOTP()` 选项。
 *
 * @param outbox - 认证邮件 outbox 写入通道（无投递能力时调用方不得注册插件）
 * @returns 官方 `emailOTP({...})` 可直接消费的选项
 */
export function buildEmailOtpOptions(outbox: EmailOtpOutbox): EmailOTPOptions {
  return {
    otpLength: EMAIL_OTP_LENGTH,
    expiresIn: EMAIL_OTP_EXPIRES_IN_SECONDS,
    allowedAttempts: EMAIL_OTP_ALLOWED_ATTEMPTS,
    // 明文 OTP 落库 = DB 读权限即账号接管；hash 与其余认证令牌同口径
    storeOTP: "hashed",
    // 与 magic-link 同口径：未知邮箱不建号，注册熔断由 user.create.before 动态兜底
    disableSignUp: true,
    sendVerificationOTP: createSendVerificationOTP(outbox),
  };
}
