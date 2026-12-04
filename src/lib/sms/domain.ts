/**
 * 短信域纯逻辑（无 IO、可单测）：场景白名单、通道标识、手机号规范化、
 * 阿里云响应码 → 稳定错误码映射。
 *
 * @remarks 本模块不 import `server-only`：发送器/插件装配/管理端共用，
 * 且错误码是 procedure 与管理端页面之间的稳定契约（不随供应商文案变化）。
 */
import { smsScenarioValues, type SmsScenario } from "@/db/schema/sms-providers";

export { smsScenarioValues, type SmsScenario };

/** 默认端点（阿里云短信 RPC 风格；DB 可覆盖为同地域私有网关） */
export const SMS_DEFAULT_ENDPOINT = "dysmsapi.aliyuncs.com";

/** 阿里云短信 OpenAPI 版本（x-acs-version） */
export const SMS_API_VERSION = "2017-05-25";

/** 发送动作名（x-acs-action） */
export const SMS_SEND_ACTION = "SendSms";

/** 单次请求超时（毫秒） */
export const SMS_REQUEST_TIMEOUT_MS = 10_000;

/** 是否是白名单内的业务场景 */
export function isSmsScenario(value: unknown): value is SmsScenario {
  return typeof value === "string" && (smsScenarioValues as readonly string[]).includes(value);
}

/**
 * 手机号规范化：去空格/连字符/括号与 `+` 前缀，仅保留数字，并剥离 `+86`/`0086`
 * 国家码（大陆号码统一存 11 位，避免同一号码两种写法绕过唯一约束）。
 *
 * @param raw - 用户输入（可含 `+86`、空格、连字符）
 * @returns 规范化后的数字串；非法输入返回 null
 */
export function normalizePhoneNumber(raw: string): string | null {
  const digits = raw
    .replace(/[\s\-()]/g, "")
    .replace(/^\+/, "")
    .replace(/^0086(?=\d{11}$)/, "")
    .replace(/^86(?=1\d{10}$)/, "");
  if (!/^\d{8,15}$/.test(digits)) return null;
  return digits;
}

/**
 * 校验手机号（CN 移动号段）。
 *
 * 当前短信通道为阿里云国内短信（签名与模板为大陆资质），因此只接受
 * 11 位大陆手机号；放开国际号码需同步替换签名/模板与发送侧号码格式。
 *
 * @param raw - 待校验号码（允许 `+86` 前缀与空格）
 * @returns 是否为合法大陆手机号
 */
export function isValidPhoneNumber(raw: string): boolean {
  const normalized = normalizePhoneNumber(raw);
  return normalized !== null && /^1[3-9]\d{9}$/.test(normalized);
}

/** 手机号脱敏（仅用于日志/管理端展示，绝不写库） */
export function maskPhoneNumber(phone: string): string {
  const digits = normalizePhoneNumber(phone) ?? phone.replace(/\D/g, "");
  if (digits.length < 7) return "***";
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

/**
 * 短信投递稳定错误码（对外契约；不含供应商细节，避免泄露配置状态）。
 *
 * - `SMS_NO_ACTIVE_PROVIDER`：未启用任何通道
 * - `SMS_PROVIDER_NOT_FOUND`：指定通道不存在（测试发送时的并发删除）
 * - `SMS_SCENARIO_INVALID`：场景不在白名单
 * - `SMS_INVALID_PHONE`：号码非法（供应商判定）
 * - `SMS_RATE_LIMITED`：供应商/网关限流
 * - `SMS_PROVIDER_REJECTED`：签名/模板/账户/余额等供应商拒绝
 * - `SMS_CREDENTIAL_DECRYPT_FAILED`：密文不可解密（密钥轮换或数据损坏）
 * - `SMS_ENDPOINT_INVALID`：端点非公网/格式非法
 * - `SMS_NETWORK_FAILED`：网络/超时/HTTP 非 2xx
 * - `SMS_RESPONSE_INVALID`：响应非 JSON 或缺少 Code
 * - `SMS_SIGNATURE_FAILED`：签名头构造失败（配置缺 AK/SK）
 */
export type SmsDeliveryErrorCode =
  | "SMS_NO_ACTIVE_PROVIDER"
  | "SMS_PROVIDER_NOT_FOUND"
  | "SMS_SCENARIO_INVALID"
  | "SMS_INVALID_PHONE"
  | "SMS_RATE_LIMITED"
  | "SMS_PROVIDER_REJECTED"
  | "SMS_CREDENTIAL_DECRYPT_FAILED"
  | "SMS_ENDPOINT_INVALID"
  | "SMS_NETWORK_FAILED"
  | "SMS_RESPONSE_INVALID"
  | "SMS_SIGNATURE_FAILED";

/** 短信投递错误（携带稳定码 + 供应商原始码，原始码只进服务端日志） */
export class SmsDeliveryError extends Error {
  constructor(
    readonly code: SmsDeliveryErrorCode,
    readonly providerCode?: string,
  ) {
    super(code);
    this.name = "SmsDeliveryError";
  }
}

/** 阿里云错误码 → 稳定码的精确映射（左列小写比较） */
const ALIYUN_ERROR_MAP: Readonly<Record<string, SmsDeliveryErrorCode>> = {
  "isv.mobile_number_illegal": "SMS_INVALID_PHONE",
  "isv.mobile_count_over_limit": "SMS_INVALID_PHONE",
  "isv.business_limit_control": "SMS_RATE_LIMITED",
  throttling: "SMS_RATE_LIMITED",
  "throttling.user": "SMS_RATE_LIMITED",
  "throttling.api": "SMS_RATE_LIMITED",
  serviceunavailable: "SMS_NETWORK_FAILED",
  "invalidaccesskeyid.notfound": "SMS_PROVIDER_REJECTED",
  signaturedoesnotmatch: "SMS_PROVIDER_REJECTED",
  "forbidden.ram": "SMS_PROVIDER_REJECTED",
  "isv.sms_signature_illegal": "SMS_PROVIDER_REJECTED",
  "isv.signature_illegal": "SMS_PROVIDER_REJECTED",
  "isv.sms_template_illegal": "SMS_PROVIDER_REJECTED",
  "isv.template_illegal": "SMS_PROVIDER_REJECTED",
  "isv.template_missing_parameters": "SMS_PROVIDER_REJECTED",
  "isv.parameter_illegal": "SMS_PROVIDER_REJECTED",
  "isv.account_abnormal": "SMS_PROVIDER_REJECTED",
  "isv.amount_not_enough": "SMS_PROVIDER_REJECTED",
  "isv.out_of_service": "SMS_PROVIDER_REJECTED",
  "isp.ram_permission_denied": "SMS_PROVIDER_REJECTED",
};

/**
 * 阿里云响应码映射。
 *
 * @param providerCode - 响应体 `Code`（成功为 "OK"）
 * @returns 稳定错误码；未知码统一 `SMS_PROVIDER_REJECTED`
 */
export function mapAliyunErrorCode(providerCode: string): SmsDeliveryErrorCode {
  return ALIYUN_ERROR_MAP[providerCode.trim().toLowerCase()] ?? "SMS_PROVIDER_REJECTED";
}

/**
 * 模板参数序列化（阿里云要求 `${code}` 形态的 JSON 字符串）。
 *
 * @param code - 验证码
 * @returns 形如 `{"code":"123456"}` 的字符串
 */
export function buildTemplateParam(code: string): string {
  return JSON.stringify({ code });
}
