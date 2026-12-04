import { parseCollections } from "@/lib/contract/stats-collections";
/**
 * 聚合统计上传载荷校验（APP API-72，V-72-01~V-72-25 的可执行形式）。
 *
 * 为什么不用 zod 描述整个 body：错误码必须按规则分流（缺字段 400 `EC-54`、
 * 禁止/多余字段 422 `EC-68`、周期语义 422 `EC-77`、体积 413 `EC-76`），
 * 交给 zod 会一律降级成 `BAD_REQUEST`。因此契约层只声明"对象 + 任意值"，
 * 由本模块逐条判定并给出可定位的 `field`/`reason`。
 *
 * 分工：本文件管"信封"（字段面、体积、标量、周期、截断标记）；
 * 集合族（直方图/维度/Top 列表）在 `stats-collections.ts`。
 */
import {
  ALLOWED_AGGREGATE_FIELDS,
  BUCKET_MINUTES,
  FORBIDDEN_FIELDS,
  STATS_RETENTION_DAYS,
  STATS_UPLOAD_LIMITS,
} from "@/lib/contract/stats-policy";
import {
  booleanValue,
  clientDay,
  fail,
  integerValue,
  timestampValue,
  type AggregatePayload,
  type Checked,
  type StatsViolation,
} from "@/lib/contract/stats-shape";

export type {
  AggregatePayload,
  Dimensions,
  DomainCount,
  IpCount,
  StatsViolation,
} from "@/lib/contract/stats-shape";

/** 校验结果 */
export type AggregateValidation =
  | { ok: true; payload: AggregatePayload; bytes: number }
  | { ok: false; violation: StatsViolation };

/** 必填字段（顺序即报错顺序） */
const REQUIRED_FIELDS = [
  "periodStart",
  "periodEnd",
  "bucketMinutes",
  "tzOffsetMinutes",
  "totalQueries",
  "p50Hist",
  "topDomains",
  "topIps",
  "dimensions",
  "protocolShare",
  "k",
] as const;

/** 5 分钟对齐（毫秒） */
const FIVE_MINUTES_MS = BUCKET_MINUTES * 60_000;

/** 24 小时（毫秒） */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 信封字段（标量 + 周期 + 截断标记） */
type EnvelopePayload = Pick<
  AggregatePayload,
  | "periodStart"
  | "periodEnd"
  | "bucketMinutes"
  | "tzOffsetMinutes"
  | "totalQueries"
  | "k"
  | "truncatedDomains"
  | "truncatedIps"
>;

/**
 * 校验并归一化聚合上传载荷。
 *
 * @param raw - 已解析的请求体（对象）
 * @param now - 当前时刻（判定 30 天窗口）
 * @returns 合法载荷或违规描述
 */
export function validateAggregatePayload(
  raw: Record<string, unknown>,
  now: Date,
): AggregateValidation {
  const envelope = parseEnvelope(raw, now);
  if (!envelope.ok) return envelope;
  const collections = parseCollections(raw, envelope.value.totalQueries);
  if (!collections.ok) return collections;
  return {
    ok: true,
    bytes: envelope.value.bytes,
    payload: { ...envelope.value.payload, ...collections.value },
  };
}

/**
 * 解析信封部分。
 *
 * @param raw - 请求体
 * @param now - 当前时刻
 * @returns 信封字段或首个违规
 */
function parseEnvelope(
  raw: Record<string, unknown>,
  now: Date,
): Checked<{ bytes: number; totalQueries: number; payload: EnvelopePayload }> {
  const surface = checkFieldSurface(raw);
  if (!surface.ok) return surface;

  const bytes = Buffer.byteLength(JSON.stringify(raw), "utf8");
  if (bytes > STATS_UPLOAD_LIMITS.maxBytes) {
    return fail("EC-76", "body", "too_large", {
      bytes,
      maxBytes: STATS_UPLOAD_LIMITS.maxBytes,
      domainCount: Array.isArray(raw.topDomains) ? raw.topDomains.length : 0,
      ipCount: Array.isArray(raw.topIps) ? raw.topIps.length : 0,
    });
  }

  const scalars = checkScalars(raw);
  if (!scalars.ok) return scalars;
  const { bucketMinutes, tzOffsetMinutes, totalQueries, k } = scalars.value;

  const period = checkPeriod(raw, now, tzOffsetMinutes);
  if (!period.ok) return period;

  const flags = checkFlags(raw);
  if (!flags.ok) return flags;

  return {
    ok: true,
    value: {
      bytes,
      totalQueries,
      payload: {
        periodStart: period.value.periodStart,
        periodEnd: period.value.periodEnd,
        bucketMinutes,
        tzOffsetMinutes,
        totalQueries,
        k,
        truncatedDomains: flags.value.truncatedDomains,
        truncatedIps: flags.value.truncatedIps,
      },
    },
  };
}

/** 字段面校验：禁止字段 → 多余字段 → 缺必填 */
function checkFieldSurface(raw: Record<string, unknown>): Checked<true> {
  const forbidden = FORBIDDEN_FIELDS.find((field) => field in raw);
  if (forbidden !== undefined) return fail("EC-68", forbidden, "forbidden_field");

  const allowed = new Set<string>(ALLOWED_AGGREGATE_FIELDS);
  const extra = Object.keys(raw).find((key) => !allowed.has(key));
  if (extra !== undefined) return fail("EC-68", extra, "unexpected_field");

  const missing = REQUIRED_FIELDS.filter((field) => !(field in raw));
  if (missing.length > 0) {
    return fail("EC-54", missing[0] ?? "body", "missing_field", { fields: missing });
  }
  return { ok: true, value: true };
}

/** 标量校验：桶宽、时区偏移、总数、匿名门槛 */
function checkScalars(
  raw: Record<string, unknown>,
): Checked<{ bucketMinutes: number; tzOffsetMinutes: number; totalQueries: number; k: number }> {
  const bucketMinutes = checkBucketMinutes(raw.bucketMinutes);
  if (!bucketMinutes.ok) return bucketMinutes;
  const tzOffsetMinutes = checkTzOffset(raw.tzOffsetMinutes);
  if (!tzOffsetMinutes.ok) return tzOffsetMinutes;
  const k = checkK(raw.k);
  if (!k.ok) return k;
  const totalQueries = checkTotalQueries(raw.totalQueries);
  if (!totalQueries.ok) return totalQueries;
  return {
    ok: true,
    value: {
      bucketMinutes: bucketMinutes.value,
      tzOffsetMinutes: tzOffsetMinutes.value,
      totalQueries: totalQueries.value,
      k: k.value,
    },
  };
}

/** 桶宽：整数且恒 5 */
function checkBucketMinutes(value: unknown): Checked<number> {
  const bucketMinutes = integerValue(value);
  if (bucketMinutes === null) return fail("EC-68", "bucketMinutes", "not_integer");
  if (bucketMinutes !== BUCKET_MINUTES)
    return fail("EC-68", "bucketMinutes", "bucket_minutes_not_5");
  return { ok: true, value: bucketMinutes };
}

/** 时区偏移：−720~840 且为 15 的倍数 */
function checkTzOffset(value: unknown): Checked<number> {
  const tzOffsetMinutes = integerValue(value);
  if (tzOffsetMinutes === null) return fail("EC-68", "tzOffsetMinutes", "not_integer");
  if (tzOffsetMinutes < -720 || tzOffsetMinutes > 840) {
    return fail("EC-68", "tzOffsetMinutes", "tz_out_of_range");
  }
  if (tzOffsetMinutes % 15 !== 0) return fail("EC-68", "tzOffsetMinutes", "tz_out_of_range");
  return { ok: true, value: tzOffsetMinutes };
}

/** 匿名门槛：整数且恒 3 */
function checkK(value: unknown): Checked<number> {
  const k = integerValue(value);
  if (k === null) return fail("EC-68", "k", "not_integer");
  if (k !== 3) return fail("EC-68", "k", "k_not_3");
  return { ok: true, value: k };
}

/** 总数：非负整数 */
function checkTotalQueries(value: unknown): Checked<number> {
  const totalQueries = integerValue(value);
  if (totalQueries === null || totalQueries < 0) {
    return fail("EC-68", "totalQueries", "negative_or_not_integer");
  }
  return { ok: true, value: totalQueries };
}

/** 周期校验：对齐、方向、跨度、客户端日、保留窗口 */
function checkPeriod(
  raw: Record<string, unknown>,
  now: Date,
  tzOffsetMinutes: number,
): Checked<{ periodStart: Date; periodEnd: Date }> {
  const periodStart = timestampValue(raw.periodStart);
  if (periodStart === null) return fail("EC-68", "periodStart", "not_timestamp");
  const periodEnd = timestampValue(raw.periodEnd);
  if (periodEnd === null) return fail("EC-68", "periodEnd", "not_timestamp");
  if (periodStart.getTime() % FIVE_MINUTES_MS !== 0)
    return fail("EC-77", "periodStart", "not_aligned_5min");
  if (periodEnd.getTime() <= periodStart.getTime())
    return fail("EC-77", "periodEnd", "end_not_after_start");
  if (periodEnd.getTime() - periodStart.getTime() > DAY_MS)
    return fail("EC-77", "periodEnd", "span_over_24h");
  if (clientDay(periodStart, tzOffsetMinutes) !== clientDay(periodEnd, tzOffsetMinutes)) {
    return fail("EC-77", "periodEnd", "crosses_client_day");
  }
  if (now.getTime() - periodStart.getTime() > STATS_RETENTION_DAYS * DAY_MS) {
    return fail("EC-77", "periodStart", "outside_retention_window");
  }
  return { ok: true, value: { periodStart, periodEnd } };
}

/**
 * 截断标记校验（缺省按 `false`）。
 *
 * @param raw - 请求体
 * @returns 两枚布尔或违规
 */
function checkFlags(
  raw: Record<string, unknown>,
): Checked<{ truncatedDomains: boolean; truncatedIps: boolean }> {
  const truncatedDomains = booleanValue(raw.truncatedDomains);
  if (truncatedDomains === null) return fail("EC-68", "truncatedDomains", "not_boolean");
  const truncatedIps = booleanValue(raw.truncatedIps);
  if (truncatedIps === null) return fail("EC-68", "truncatedIps", "not_boolean");
  return { ok: true, value: { truncatedDomains, truncatedIps } };
}
