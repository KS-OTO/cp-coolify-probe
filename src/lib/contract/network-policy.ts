/**
 * 网络策略契约（P2-04，APP API-49）。
 *
 * 依据：`api_req/03_防护方案与策略对象.md:602-663`（字段、校验、错误码）与
 * `00_合并口径与基线.md:92-93`（枚举线值）、`08_接口_契约_错误码.md:76-91`（能力位）。
 *
 * 本模块只做**纯函数**：结构宽松（未知字段忽略，字段只增不改）由 zod 承担，
 * 语义校验逐字段返回 `{ code, field, reason }`，由 handler 映射为
 * `422 EC-64`（字段非法）/ `422 EC-66`（URL 含凭据或协议不安全）。
 */
import { z } from "zod";

/** 解析方式 */
export type ResolutionMode = "system" | "encrypted";

/** 加密 DNS 传输方式 */
export type DnsMode = "doh" | "dot";

/** 上游调度模式 */
export type UpstreamMode = "load_balance" | "parallel" | "fastest_addr";

/** 拦截响应模式 */
export type BlockMode = "nxdomain" | "zero_ip" | "custom_ip";

/** 上游条目 */
export interface UpstreamEntry {
  /** `https://`（DoH）或 `tls://`（DoT）地址 */
  url: string;
  /** 传输方式，缺省由 scheme 推导 */
  protocol: DnsMode;
  /** 预置或自定义 */
  source: "preset" | "custom";
}

/** 网络策略 DTO（GET 响应与 PUT 回显） */
export interface NetworkPolicyDto {
  resolutionMode: ResolutionMode;
  dnsMode: DnsMode | null;
  upstreams: UpstreamEntry[];
  upstreamMode: UpstreamMode;
  timeoutMs: number;
  bootstrapDns: string[];
  fallbackUpstreams: string[];
  cacheEnabled: boolean;
  cacheSizeMb: number;
  cacheOptimistic: boolean;
  cacheMinTtl: number;
  cacheMaxTtl: number;
  blockMode: BlockMode;
  blockCustomIps: string[];
  blockedTtlSeconds: number;
  blockAaaa: boolean;
  /** 与 `policyRevision` 恒等（只读） */
  revision: number;
  /** 最后写入时刻（只读） */
  updatedAt: string | null;
  /** 最后写入设备（只读，账号通道写入为 null） */
  updatedByDeviceId: string | null;
}

/** 语义校验问题 */
export interface NetworkPolicyProblem {
  /** `EC-64` 字段非法 / `EC-66` URL 不安全 */
  code: "EC-64" | "EC-66";
  field: string;
  reason: string;
}

/** 服务端可用范围内值与上限（GET `data.limits`） */
export const NETWORK_POLICY_LIMITS = {
  resolutionModes: ["system", "encrypted"] as const,
  upstreams: { min: 1, max: 10 },
  bootstrapDns: { min: 0, max: 3 },
  fallbackUpstreams: { min: 0, max: 10 },
  timeoutMs: { min: 1000, max: 10000, step: 500 },
  cacheSizeMb: { min: 1, max: 64 },
  ttlSec: { min: 0, max: 86400 },
  blockCustomIps: { min: 1, max: 2 },
} as const;

/** 服务端能力并集（`08_接口_契约_错误码.md:76-91`） */
export const CAPABILITY_UNION = ["CAP-02", "CAP-04", "CAP-05", "CAP-09"] as const;

/** 只读字段：出现即 `EC-64` */
export const NETWORK_POLICY_READ_ONLY_FIELDS = [
  "revision",
  "updatedAt",
  "updatedByDeviceId",
  "policyId",
] as const;

/** 新账号默认策略（`03_数据模型.md:202-241`：`system` 下上游保持占位） */
export const NETWORK_POLICY_DEFAULTS: NetworkPolicyDto = {
  resolutionMode: "system",
  dnsMode: null,
  upstreams: [],
  upstreamMode: "load_balance",
  timeoutMs: 5000,
  bootstrapDns: [],
  fallbackUpstreams: [],
  cacheEnabled: true,
  cacheSizeMb: 16,
  cacheOptimistic: false,
  cacheMinTtl: 0,
  cacheMaxTtl: 86400,
  blockMode: "nxdomain",
  blockCustomIps: [],
  blockedTtlSeconds: 0,
  blockAaaa: false,
  revision: 1,
  updatedAt: null,
  updatedByDeviceId: null,
};

/** PUT 入参结构（宽松：语义由 {@link validateNetworkPolicyInput} 检查） */
export const networkPolicyPutSchema = z.looseObject({
  expectedRevision: z.number().int().min(1),
});

/**
 * 判定 IPv4 字面量。
 *
 * @param value - 待判定字符串
 * @returns 是否合法 IPv4
 */
function isIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

/**
 * 判定 IPv6 字面量（含 `::` 压缩形式，不做地址族归一）。
 *
 * @param value - 待判定字符串
 * @returns 是否合法 IPv6
 */
function isIpv6(value: string): boolean {
  if (!value.includes(":")) return false;
  if (!/^[\d:a-fA-F]+$/.test(value)) return false;
  const doubleColons = value.split("::").length - 1;
  return doubleColons <= 1;
}

/**
 * 判定 IP 字面量（v4 或 v6）。
 *
 * @param value - 待判定字符串
 * @returns 是否 IP 字面量
 */
export function isIpLiteral(value: string): boolean {
  return isIpv4(value) || isIpv6(value);
}
