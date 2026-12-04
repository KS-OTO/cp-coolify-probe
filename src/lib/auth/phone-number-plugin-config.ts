/**
 * 官方 phoneNumber 插件服务端选项装配（Phase 5）。
 *
 * 设计要点：
 * - `sendOTP` 只持有"发送闭包"，每次调用重新读取启用中的短信通道配置，
 *   因此管理端改签名/模板/密钥后**无需重建 auth 实例**
 * - 验证码参数固定为 6 位 / 5 分钟 / 3 次尝试（与前端输入框位数对齐；
 *   插件把 `code:attempts` 写入 verification 表，尝试次数由官方审计）
 * - `requireVerification` 影响的是 `sign-in/phone-number` 通道：注册开放期取
 *   产品默认 false（手机号仅用于绑定/换绑）；注册关闭（平台封闭）时收紧为
 *   true，未验证手机号的账号不得走手机号登录
 *
 * @remarks
 * - 本模块仅服务端消费；`resolveRequireVerification` 为纯函数可直接单测
 * - 短信服务与设置表均在**调用期**动态 import（沿用 procedures 的「避免与 DB
 *   链静态耦合」范式）：认证实例构建不引入发送器/DB 模块图，测试也不必加载真实链路
 */
import type { PhoneNumberOptions } from "better-auth/plugins/phone-number";

import { isValidPhoneNumber } from "@/lib/sms/domain";

/** 验证码位数（与前端输入框位数共用本常量语义） */
export const PHONE_OTP_LENGTH = 6;

/** 验证码有效期（秒） */
export const PHONE_OTP_EXPIRES_IN_SECONDS = 300;

/** 单条验证码允许的错误尝试次数 */
export const PHONE_OTP_ALLOWED_ATTEMPTS = 3;

/** 注册开关在 system_settings 中的键 */
const ALLOW_REGISTRATION_KEY = "allow_registration";

/** better-auth sendOTP 回调签名 */
export type SendOtpCallback = (data: { phoneNumber: string; code: string }) => Promise<void>;

/** 可注入依赖（单测接缝；生产调用不传，走真实实现） */
export interface PhoneNumberOptionsDeps {
  /** 覆盖短信发送闭包（默认读取启用通道的阿里云发送器） */
  sendOtp?: SendOtpCallback;
  /** 覆盖注册开关读取（默认读 system_settings.allow_registration） */
  readAllowRegistration?: () => Promise<boolean>;
}

/**
 * 是否要求手机号已验证才能通过手机号登录。
 *
 * @param allowRegistration - 平台是否开放注册
 * @returns 注册开放 → false（产品默认）；注册关闭 → true
 */
export function resolveRequireVerification(allowRegistration: boolean): boolean {
  return !allowRegistration;
}

/**
 * 读取注册开关（缺省视为开放，与系统设置页默认值一致）。
 *
 * @returns 是否允许注册
 */
async function readAllowRegistration(): Promise<boolean> {
  try {
    const { getSetting } = await import("@/data/system-settings");
    return (await getSetting(ALLOW_REGISTRATION_KEY)) !== "false";
  } catch {
    // 设置表不可读时不阻断认证实例构建：按产品默认（开放）处理
    return true;
  }
}

/**
 * 构造 official `phoneNumber(...)` 选项。
 *
 * @param deps - 可选依赖覆盖（仅测试使用）
 * @returns better-auth phoneNumber 插件选项
 */
export async function buildPhoneNumberOptions(
  deps: PhoneNumberOptionsDeps = {},
): Promise<PhoneNumberOptions> {
  // 动态 import：静态导入会把发送器/DB 模块图带进认证实例构建（测试亦需真实链路），
  // 与 procedures 的动态 DAL 范式一致
  const sendOtp = deps.sendOtp ?? (await import("@/lib/sms/service")).buildSendOtp("verify");
  const allowRegistration = await (deps.readAllowRegistration ?? readAllowRegistration)();
  return {
    otpLength: PHONE_OTP_LENGTH,
    expiresIn: PHONE_OTP_EXPIRES_IN_SECONDS,
    allowedAttempts: PHONE_OTP_ALLOWED_ATTEMPTS,
    requireVerification: resolveRequireVerification(allowRegistration),
    // 服务端二次校验：客户端表单之外的直连请求同样只接受规范化大陆手机号
    phoneNumberValidator: (phoneNumber) => isValidPhoneNumber(phoneNumber),
    sendOTP: async ({ phoneNumber, code }) => {
      await sendOtp({ phoneNumber, code });
    },
    // 手机号找回密码验证码：与绑定验证码共用短信通道（供应商按 scenario 选择）
    sendPasswordResetOTP: async ({ phoneNumber, code }) => {
      await sendOtp({ phoneNumber, code });
    },
  };
}
