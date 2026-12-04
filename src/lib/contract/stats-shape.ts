/**
 * 统计载荷的公共形状（API-71 / API-72 与查询侧共用）。
 *
 * 只放类型与无副作用的小工具，不放规则——规则在 `stats-aggregate.ts`
 * （信封）与 `stats-collections.ts`（集合）里，便于单测逐条覆盖。
 */
/** 违规结果（`code` 决定 HTTP 状态与机器码） */
export interface StatsViolation {
  /** 目录错误码（`EC-54` 400 / `EC-68` 422 / `EC-76` 413 / `EC-77` 422） */
  code: "EC-54" | "EC-68" | "EC-76" | "EC-77";
  /** 定位字段（缺失时为第一个缺失项） */
  field: string;
  /** 机器判定原因（稳定字符串，便于端上分支） */
  reason: string;
  /** 附加数据（`EC-54` 的 `fields`、`EC-76` 的体积明细） */
  data?: Record<string, unknown>;
}

import { asRecord } from "@/lib/json";

/** 归一化后的域名计数项 */
export interface DomainCount {
  /** 域名（小写、无尾点、punycode） */
  domain: string;
  /** 计数（≥1） */
  count: number;
}

/** 归一化后的 IP 计数项 */
export interface IpCount {
  /** 规范化文本 IP（IPv4 点分十进制或 IPv6 压缩形式） */
  ip: string;
  /** 计数（≥1） */
  count: number;
}

/** 五段维度（缺省段以 `undefined` 表示 `not_instrumented`） */
export interface Dimensions {
  /** 拦截来源计数（必含 `none`） */
  blockReason: Record<string, number>;
  /** 目的国家计数（未采集缺省） */
  destinationCountry?: Record<string, number>;
  /** 加密占比计数（与 `protocolShare` 同源） */
  encryptedShare: Record<string, number>;
  /** 查询类型计数（未采集缺省） */
  qtypeMix?: Record<string, number>;
  /** 结果类型计数（未采集缺省） */
  rcodeMix?: Record<string, number>;
}

/** 通过校验的上传载荷 */
export interface AggregatePayload {
  /** 周期起点（ISO 8601 UTC） */
  periodStart: Date;
  /** 周期终点（ISO 8601 UTC，右开） */
  periodEnd: Date;
  /** 桶宽（恒 5） */
  bucketMinutes: number;
  /** 设备时区偏移（分钟） */
  tzOffsetMinutes: number;
  /** 周期查询总数 */
  totalQueries: number;
  /** 24 槽直方图 */
  p50Hist: number[];
  /** Top 域名 */
  topDomains: DomainCount[];
  /** Top IP */
  topIps: IpCount[];
  /** 域名是否被截断 */
  truncatedDomains: boolean;
  /** IP 是否被截断 */
  truncatedIps: boolean;
  /** 五段维度 */
  dimensions: Dimensions;
  /** 协议占比 */
  protocolShare: { system: number; encrypted: number };
  /** 匿名门槛版本（恒 3） */
  k: number;
}

/** 单条规则的判定结果 */
export type Checked<T> = { ok: true; value: T } | { ok: false; violation: StatsViolation };

/**
 * 构造违规结果。
 *
 * @param code - 目录错误码
 * @param field - 定位字段
 * @param reason - 机器判定原因
 * @param data - 附加数据
 * @returns 失败结果
 */
export function fail(
  code: StatsViolation["code"],
  field: string,
  reason: string,
  data?: Record<string, unknown>,
): { ok: false; violation: StatsViolation } {
  return { ok: false, violation: { code, field, reason, ...(data === undefined ? {} : { data }) } };
}

/**
 * 整数取值。
 *
 * @param value - 任意值
 * @returns 整数；非整数/非有限返回 null
 */
export function integerValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value)
    ? value
    : null;
}

/**
 * 布尔取值（缺省按 `false`）。
 *
 * @param value - 任意值
 * @returns 布尔；非布尔返回 null
 */
export function booleanValue(value: unknown): boolean | null {
  if (value === undefined) return false;
  return typeof value === "boolean" ? value : null;
}

/**
 * 时间解析（仅接受可解析的 ISO 字符串）。
 *
 * @param value - 任意值
 * @returns `Date`；不可解析返回 null
 */
export function timestampValue(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 客户端日（以 `tzOffsetMinutes` 折算的 `YYYY-MM-DD`）。
 *
 * @param at - 时刻
 * @param tzOffsetMinutes - 设备时区偏移（分钟）
 * @returns `YYYY-MM-DD`
 */
export function clientDay(at: Date, tzOffsetMinutes: number): string {
  return new Date(at.getTime() + tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/**
 * 整数数组。
 *
 * @param value - 任意值
 * @returns 整数数组；否则 null
 */
export function integerArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const result: number[] = [];
  for (const item of value) {
    const parsed = integerValue(item);
    if (parsed === null) return null;
    result.push(parsed);
  }
  return result;
}

/**
 * 求和。
 *
 * @param values - 数字数组
 * @returns 总和
 */
export function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * 对象形态校验。
 *
 * @param value - 任意值
 * @returns 普通对象；否则 null
 */
export function objectValue(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return asRecord(value);
}
