import "server-only";
import { createHash, createHmac } from "node:crypto";

import type { SmsMethod } from "@/db/schema/sms-providers";
import { assertPublicSmtpHost } from "@/lib/email/security";
import { asRecord } from "@/lib/json";

import {
  buildTemplateParam,
  mapAliyunErrorCode,
  SMS_API_VERSION,
  SMS_DEFAULT_ENDPOINT,
  SMS_REQUEST_TIMEOUT_MS,
  SMS_SEND_ACTION,
  SmsDeliveryError,
} from "./domain";

/**
 * 阿里云短信发送器（原生 fetch + ACS3-HMAC-SHA256 签名 V3，零第三方依赖）。
 *
 * 请求形状严格对齐官方《V3 版本请求体 & 签名机制》的 RPC 风格示例：
 * 业务参数全部放 query（CanonicalQueryString 即 URL query 原文），空 body，
 * `x-acs-*` 公共头参与签名。文档示例向量已作为单测回归断言（见 aliyun.test.ts）。
 *
 * @remarks 本模块只做「构造请求 + 解析响应」，不读库、不做业务场景判断。
 */

/** AccessKey 凭据（仅存在于本次发送的内存中） */
export interface AliyunSmsCredentials {
  accessKeyId: string;
  accessKeySecret: string;
}

/** 签名请求入参 */
export interface AliyunSignedRequestInput {
  credentials: AliyunSmsCredentials;
  endpoint: string;
  method: SmsMethod;
  /** 业务参数（不含 x-acs-* 公共头） */
  params: Readonly<Record<string, string>>;
  /** 固定时间戳（单测注入；生产缺省为当前时间） */
  now?: Date;
  /** 固定随机串（单测注入） */
  nonce?: string;
  /** 动作名覆盖（默认 SendSms；官方签名向量回归断言需要） */
  action?: string;
  /** API 版本覆盖（默认短信 2017-05-25） */
  version?: string;
}

/** 签名后的可发送请求 */
export interface AliyunSignedRequest {
  method: SmsMethod;
  url: string;
  headers: Record<string, string>;
}

/** 发送结果（只回传阿里云请求 ID 与业务 ID，不含号码） */
export interface AliyunSendResult {
  requestId: string | null;
  bizId: string | null;
}

/**
 * RFC3986 百分号编码（阿里云 Canonical 规则：仅 `A-Za-z0-9-_.~` 不编码）。
 *
 * @param value - 原始值
 * @returns 编码后的值
 */
export function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * 是否允许的端点半成品：仅主机名（可含端口），禁止协议/路径/查询。
 *
 * @param endpoint - 库中配置的端点
 * @returns 规范化后的主机名；非法返回 null
 */
export function normalizeEndpoint(endpoint: string): string | null {
  const trimmed = endpoint.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * 校验端点可达性与公网性（SSRF 防护）。
 *
 * 默认端点（阿里云官方域名常量）跳过 DNS 复查；管理端自定义端点必须解析到
 * 公网地址（复用邮件模块同一套私网阻断表，避免第二份实现漂移）。
 *
 * @param endpoint - 库中配置的端点
 * @returns 规范化主机名
 */
export async function assertSmsEndpoint(endpoint: string): Promise<string> {
  const normalized = normalizeEndpoint(endpoint);
  if (!normalized) throw new SmsDeliveryError("SMS_ENDPOINT_INVALID");
  if (normalized === SMS_DEFAULT_ENDPOINT) return normalized;
  try {
    await assertPublicSmtpHost(normalized);
  } catch {
    throw new SmsDeliveryError("SMS_ENDPOINT_INVALID");
  }
  return normalized;
}

/** ISO8601 UTC 秒级时间（x-acs-date 格式：yyyy-MM-ddTHH:mm:ssZ） */
function toAcsDate(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** 参数按名升序编码拼接（CanonicalQueryString） */
export function buildCanonicalQueryString(params: Readonly<Record<string, string>>): string {
  return Object.keys(params)
    .toSorted()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key] ?? "")}`)
    .join("&");
}

/** SHA256 十六进制摘要（小写 Base16） */
function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * 构造 CanonicalRequest（官方伪代码逐行对齐，导出以便单测断言中间产物）。
 *
 * @param input - 方法/URI/query/签名头/body 摘要
 * @returns CanonicalRequest 字符串
 */
export function buildCanonicalRequest(input: {
  method: string;
  canonicalUri: string;
  canonicalQueryString: string;
  canonicalHeaders: string;
  signedHeaders: string;
  hashedPayload: string;
}): string {
  return [
    input.method.toUpperCase(),
    input.canonicalUri,
    input.canonicalQueryString,
    input.canonicalHeaders,
    input.signedHeaders,
    input.hashedPayload,
  ].join("\n");
}

/**
 * 构造并签名阿里云 RPC 请求。
 *
 * @param input - 凭据、端点、业务参数
 * @returns 可直接 fetch 的 URL + 请求头
 */
// oxlint-disable-next-line complexity -- ACS3 签名步骤为线性协议实现
export function signAliyunRequest(input: AliyunSignedRequestInput): AliyunSignedRequest {
  const host = normalizeEndpoint(input.endpoint);
  if (!host) throw new SmsDeliveryError("SMS_ENDPOINT_INVALID");
  const { accessKeyId, accessKeySecret } = input.credentials;
  if (!accessKeyId || !accessKeySecret) throw new SmsDeliveryError("SMS_SIGNATURE_FAILED");

  const canonicalQueryString = buildCanonicalQueryString(input.params);
  // 空 body：摘要固定为 SHA256("")，仍需随请求发送（网关复核）
  const hashedPayload = sha256Hex("");
  const headers: Record<string, string> = {
    host,
    "x-acs-action": input.action ?? SMS_SEND_ACTION,
    "x-acs-content-sha256": hashedPayload,
    "x-acs-date": toAcsDate(input.now ?? new Date()),
    "x-acs-signature-nonce": input.nonce ?? crypto.randomUUID().replaceAll("-", ""),
    "x-acs-version": input.version ?? SMS_API_VERSION,
  };
  const signedHeaders = Object.keys(headers).toSorted().join(";");
  const canonicalHeaders = Object.keys(headers)
    .toSorted()
    .map((name) => `${name}:${(headers[name] ?? "").trim()}\n`)
    .join("");
  const canonicalRequest = buildCanonicalRequest({
    method: input.method,
    canonicalUri: "/",
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    hashedPayload,
  });
  const stringToSign = `ACS3-HMAC-SHA256\n${sha256Hex(canonicalRequest)}`;
  const signature = createHmac("sha256", accessKeySecret)
    .update(stringToSign, "utf8")
    .digest("hex");

  return {
    method: input.method,
    url: `https://${host}/?${canonicalQueryString}`,
    headers: {
      // 不发送 host 头（fetch 禁止手工设置 host，由运行时填充；签名仍以其为准）
      "x-acs-action": headers["x-acs-action"] ?? "",
      "x-acs-content-sha256": hashedPayload,
      "x-acs-date": headers["x-acs-date"] ?? "",
      "x-acs-signature-nonce": headers["x-acs-signature-nonce"] ?? "",
      "x-acs-version": headers["x-acs-version"] ?? "",
      accept: "application/json",
      authorization: `ACS3-HMAC-SHA256 Credential=${accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`,
    },
  };
}

/** 解析阿里云响应体（非 JSON / 缺 Code 视为协议异常） */
function parseAliyunResponse(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new SmsDeliveryError("SMS_RESPONSE_INVALID");
    }
    const record = asRecord(parsed);
    if (typeof record.Code !== "string" && typeof record.Code !== "undefined") {
      throw new SmsDeliveryError("SMS_RESPONSE_INVALID");
    }
    return record;
  } catch (error) {
    if (error instanceof SmsDeliveryError) throw error;
    throw new SmsDeliveryError("SMS_RESPONSE_INVALID");
  }
}

/** 从响应记录读取字符串字段（缺失/非字符串返回 null） */
function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 发送入参（业务参数已定型） */
export interface AliyunSendSmsInput extends AliyunSignedRequestInput {
  /** 目标号码（规范化数字） */
  phoneNumber: string;
  signName: string;
  templateCode: string;
  code: string;
  /** 注入点（单测替换 fetch） */
  fetchImpl?: typeof fetch;
}

/**
 * 调用阿里云 SendSms。
 *
 * @param input - 发送入参
 * @returns 阿里云请求 ID 与业务 ID
 * @throws SmsDeliveryError 稳定错误码（供应商原始码保留在 providerCode）
 */
export async function sendAliyunSms(input: AliyunSendSmsInput): Promise<AliyunSendResult> {
  const signed = signAliyunRequest({
    ...input,
    params: {
      PhoneNumbers: input.phoneNumber,
      SignName: input.signName,
      TemplateCode: input.templateCode,
      TemplateParam: buildTemplateParam(input.code),
    },
  });

  const response = await fetchAliyun(signed, input.fetchImpl ?? fetch);

  let bodyText: string;
  try {
    bodyText = await response.text();
  } catch {
    throw new SmsDeliveryError("SMS_NETWORK_FAILED");
  }
  const record = parseAliyunResponse(bodyText);
  const providerCode = readString(record, "Code");
  if (providerCode !== null && providerCode !== "OK") {
    throw new SmsDeliveryError(mapAliyunErrorCode(providerCode), providerCode);
  }
  if (!response.ok && providerCode === null) {
    throw new SmsDeliveryError("SMS_NETWORK_FAILED");
  }
  return {
    requestId: readString(record, "RequestId"),
    bizId: readString(record, "BizId"),
  };
}

/** 统一请求入口：禁重定向 + 超时，网络异常归一为稳定错误码。 */
async function fetchAliyun(
  signed: AliyunSignedRequest,
  fetchImpl: typeof fetch,
): Promise<Response> {
  try {
    return await fetchImpl(signed.url, {
      method: signed.method,
      headers: signed.headers,
      // 禁止跟随重定向：防止自定义端点把请求引向内网（SSRF 二次跳转）
      redirect: "error",
      signal: AbortSignal.timeout(SMS_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new SmsDeliveryError("SMS_NETWORK_FAILED");
  }
}

/** 单条发送回执（阿里云 QuerySendDetails 明细） */
export interface AliyunSmsSendDetail {
  /** 手机号（含区号） */
  phoneNumber: string;
  /** 1=等待回执 2=失败 3=成功 */
  sendStatus: number;
  /** 运营商/网关失败码（成功为 "DELIVERED"） */
  errCode: string | null;
  /** 短信内容（含签名） */
  content: string | null;
  /** 发送时间（yyyy-MM-dd HH:mm:ss，北京时间） */
  sendDate: string | null;
  /** 回执时间 */
  receiveDate: string | null;
  /** 模板编码 */
  templateCode: string | null;
}

/** 发送回执查询入参 */
export interface AliyunQuerySendDetailsInput {
  /** 凭据（与发送相同） */
  credentials: AliyunSmsCredentials;
  /** 接入点（缺省官方端点） */
  endpoint?: string;
  /** 手机号（规范化数字） */
  phoneNumber: string;
  /** 发送日期（yyyyMMdd，阿里云按北京时间） */
  sendDate: string;
  /** 注入点（单测替换 fetch） */
  fetchImpl?: typeof fetch;
  /** 固定时间戳（单测注入） */
  now?: Date;
}

/**
 * 查询阿里云短信发送回执（SendSms 异步，最终是否送达以本接口为准）。
 *
 * @param input - 查询入参
 * @returns 请求 ID 与明细列表（新→旧）
 * @throws SmsDeliveryError 网络/协议/供应商错误
 */
export async function queryAliyunSmsSendDetails(
  input: AliyunQuerySendDetailsInput,
): Promise<{ requestId: string | null; details: AliyunSmsSendDetail[] }> {
  const signed = signAliyunRequest({
    credentials: input.credentials,
    endpoint: input.endpoint ?? SMS_DEFAULT_ENDPOINT,
    method: "POST",
    action: "QuerySendDetails",
    version: "2017-05-25",
    ...(input.now ? { now: input.now } : {}),
    params: {
      PhoneNumber: input.phoneNumber,
      SendDate: input.sendDate,
      PageSize: "10",
      CurrentPage: "1",
    },
  });
  const response = await fetchAliyun(signed, input.fetchImpl ?? fetch);
  const record = parseAliyunResponse(await response.text());
  const providerCode = readString(record, "Code");
  if (providerCode !== "OK") {
    throw new SmsDeliveryError(
      providerCode ? mapAliyunErrorCode(providerCode) : "SMS_NETWORK_FAILED",
      providerCode ?? undefined,
    );
  }
  const list = readRecordList(record, "SmsSendDetailDTOs", "SmsSendDetailDTO");
  return {
    requestId: readString(record, "RequestId"),
    details: list.map(toSendDetail),
  };
}

/** 读取嵌套明细数组（缺失/形状异常返回空数组） */
function readRecordList(
  record: Record<string, unknown>,
  objectKey: string,
  listKey: string,
): Record<string, unknown>[] {
  const container = record[objectKey];
  if (typeof container !== "object" || container === null) return [];
  const list = asRecord(container)[listKey];
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null && !Array.isArray(item),
  );
}

/** 明细记录 → 稳定 DTO */
function toSendDetail(record: Record<string, unknown>): AliyunSmsSendDetail {
  const status = record.SendStatus;
  return {
    phoneNumber: readString(record, "PhoneNum") ?? "",
    sendStatus: typeof status === "number" ? status : Number(status ?? 0),
    errCode: readString(record, "ErrCode"),
    content: readString(record, "Content"),
    sendDate: readString(record, "SendDate"),
    receiveDate: readString(record, "ReceiveDate"),
    templateCode: readString(record, "TemplateCode"),
  };
}
