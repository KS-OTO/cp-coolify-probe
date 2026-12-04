import "server-only";
import type { SmsScenario } from "@/db/schema/sms-providers";

import { assertSmsEndpoint, sendAliyunSms } from "./aliyun";
import {
  isSmsScenario,
  isValidPhoneNumber,
  normalizePhoneNumber,
  SmsDeliveryError,
} from "./domain";
import {
  getEnabledSmsProvider,
  getSmsProviderConnection,
  type SmsProviderConnection,
} from "./providers";

/**
 * 短信发送服务（唯一发送入口）：业务场景校验 → 读通道 → 解密密钥 → 签名发送。
 *
 * @remarks
 * - 每次发送都重新读取通道配置（管理端切换通道/改模板后**立即生效**，无需重建
 *   auth 实例）：插件装配拿到的是闭包，不是配置快照
 * - 失败只记录结构化元信息（providerId / 稳定码 / 供应商码），**不记录手机号与验证码**
 */

/** 单次发送入参 */
export interface SendSmsOtpInput {
  phoneNumber: string;
  code: string;
  /** 业务场景（缺省 verify；必须命中白名单） */
  scenario?: SmsScenario;
}

/** 发送结果（不含号码/验证码，可安全写审计） */
export interface SendSmsResult {
  providerId: string;
  requestId: string | null;
  bizId: string | null;
}

/** 记录发送失败（脱敏：无号码、无验证码、无密钥） */
function reportDeliveryFailure(providerId: string | null, error: unknown): void {
  const code = error instanceof SmsDeliveryError ? error.code : "SMS_UNKNOWN";
  const providerCode = error instanceof SmsDeliveryError ? error.providerCode : undefined;
  console.error("[sms-delivery-failed]", {
    ...(providerId ? { providerId } : {}),
    code,
    ...(providerCode ? { providerCode } : {}),
  });
}

/**
 * 规范化并校验号码（场景白名单同时校验）。
 *
 * @param phoneNumber - 原始号码
 * @param scenario - 业务场景
 * @returns 规范化号码
 * @throws SmsDeliveryError SMS_SCENARIO_INVALID / SMS_INVALID_PHONE
 */
function normalizeTarget(phoneNumber: string, scenario: SmsScenario): string {
  if (!isSmsScenario(scenario)) throw new SmsDeliveryError("SMS_SCENARIO_INVALID");
  const normalized = normalizePhoneNumber(phoneNumber);
  if (normalized === null || !isValidPhoneNumber(normalized)) {
    throw new SmsDeliveryError("SMS_INVALID_PHONE");
  }
  return normalized;
}

/**
 * 用指定通道发送验证码（核心发送；失败已记录脱敏日志）。
 *
 * @param provider - 已解密的发送连接
 * @param input - 号码与验证码
 * @returns 发送结果
 * @throws SmsDeliveryError 稳定错误码
 */
export async function sendSmsViaProvider(
  provider: SmsProviderConnection,
  input: { phoneNumber: string; code: string },
): Promise<SendSmsResult> {
  try {
    const endpoint = await assertSmsEndpoint(provider.endpoint);
    const result = await sendAliyunSms({
      credentials: {
        accessKeyId: provider.accessKeyId,
        accessKeySecret: provider.accessKeySecret,
      },
      endpoint,
      method: provider.method,
      params: {},
      phoneNumber: input.phoneNumber,
      signName: provider.signName,
      templateCode: provider.templateCode,
      code: input.code,
    });
    return { providerId: provider.id, ...result };
  } catch (error) {
    reportDeliveryFailure(provider.id, error);
    throw error;
  }
}

/**
 * 使用当前生效通道发送一条验证码短信。
 *
 * @param input - 号码、验证码、场景
 * @returns 发送结果
 * @throws SmsDeliveryError 稳定错误码
 */
export async function sendSmsOtp(input: SendSmsOtpInput): Promise<SendSmsResult> {
  const scenario = input.scenario ?? "verify";
  const phoneNumber = normalizeTarget(input.phoneNumber, scenario);
  const provider = await getEnabledSmsProvider().catch((error: unknown) => {
    reportDeliveryFailure(null, error);
    throw error;
  });
  if (!provider) throw new SmsDeliveryError("SMS_NO_ACTIVE_PROVIDER");
  return sendSmsViaProvider(provider, { phoneNumber, code: input.code });
}

/**
 * 构造 better-auth `phoneNumber({ sendOTP })` 所需的发送闭包。
 *
 * @param scenario - 该通道对应的业务场景（默认 verify）
 * @returns 官方签名 `({ phoneNumber, code }) => Promise<void>` 的发送函数
 */
export function buildSendOtp(
  scenario: SmsScenario = "verify",
): (data: { phoneNumber: string; code: string }) => Promise<void> {
  return async ({ phoneNumber, code }) => {
    await sendSmsOtp({ phoneNumber, code, scenario });
  };
}

/**
 * 管理端测试发送（真实短信，不写 verification 表，无法用于登录验证）。
 *
 * @param input - 通道 ID、目标号码、场景
 * @returns 发送结果
 * @throws SmsDeliveryError 稳定错误码
 */
export async function sendTestSms(input: {
  providerId: string;
  phoneNumber: string;
  scenario?: SmsScenario;
}): Promise<SendSmsResult> {
  const scenario = input.scenario ?? "verify";
  const phoneNumber = normalizeTarget(input.phoneNumber, scenario);
  const provider = await getSmsProviderConnection(input.providerId);
  if (!provider) throw new SmsDeliveryError("SMS_PROVIDER_NOT_FOUND");
  const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");
  return sendSmsViaProvider(provider, { phoneNumber, code });
}
