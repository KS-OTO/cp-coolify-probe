/**
 * 统计查询处理器（P3-02：API-73 `GET /api/v1/stats/aggregate`）。
 *
 * 依据：APP `04_统计与隐私.md` §4（含 `V-73-01~V-73-14`）。
 *
 * 纪律：
 * - 双通道（设备 / 账号），视角越权一律 403 `EC-29`，不泄露设备或方案是否存在；
 * - 区间整 5 分钟对齐、跨度 ≤30 天、不早于保留窗口，违反一律 422 `EC-77`；
 * - 账号级域名/IP 维度需 ≥3 台已同意设备（403 `EC-67`，响应只含计数）；
 * - 防护方案级域名维度回 200 但 `items` 为空（`suppressedReason=policyScope`）；
 * - 删除进行中 409 `EC-78` + `purgeEta`；
 * - 上行字段无来源的汇总项如实返回 `null`，不以 0 冒充。
 */
import { ORPCError, implement } from "@orpc/server";

import { countAccountDevices } from "@/data/devices";
import { listStatsPeriods, type StatsPeriodRow } from "@/data/stats";
import { findActivePurge } from "@/data/stats-purge";
import { createSlidingWindowLimiter } from "@/lib/contract/rate-limit";
import {
  buildDimensionItems,
  summarizeStats,
  type StatsDimensionItem,
  type StatsSummary,
} from "@/lib/contract/stats-aggregation";
import {
  DEFAULT_STATS_DIMENSION,
  STATS_DIMENSIONS,
  dimensionContainsDomain,
  isStatsDimensionCode,
  type StatsDimensionCode,
  type StatsDimensionDef,
} from "@/lib/contract/stats-dimensions";
import {
  BUCKET_MINUTES,
  DOMAIN_K_ANONYMITY,
  STATS_RETENTION_DAYS,
} from "@/lib/contract/stats-policy";
import type { Context } from "@/server/context";

import { deviceOrAccountAuthMiddleware } from "../devices/middleware";
import { STATS_ERROR_CODES, statsErrors } from "./contracts";
import { guardStatsRate, statsParamInvalid } from "./procedure-errors";
import {
  consentRequired,
  purgeInProgress,
  resolveQueryScope,
  type ResolvedScope,
  type StatsCaller,
} from "./query-auth";
import { statsQueryContract } from "./query-contracts";

/** 查询频控（30 次/分钟/主体） */
const QUERY_LIMIT_MAX = 30;
/** 频控窗口 */
const WINDOW_MS = 60_000;
/** 桶对齐粒度（5 分钟） */
const ALIGN_MS = BUCKET_MINUTES * 60 * 1000;
/** 单次查询最大跨度（30 天） */
const MAX_SPAN_MS = STATS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
/** 明细缺省条数 */
const DEFAULT_ITEMS = 10;

/** 查询频控桶 */
const QUERY_LIMIT = createSlidingWindowLimiter({ limit: QUERY_LIMIT_MAX, windowMs: WINDOW_MS });

/** 清空频控桶（仅测试） */
export function resetQueryRateLimits(): void {
  QUERY_LIMIT.reset();
}

const impl = implement(statsQueryContract).$context<Context>().use(deviceOrAccountAuthMiddleware);

/**
 * 频控判定（超限抛 429）。
 *
 * @param subject - 桶键（设备 / 账号）
 * @param resHeaders - 响应头（写 `Retry-After`）
 */
function guardRate(ownerKey: string, resHeaders: Headers | undefined): void {
  guardStatsRate(QUERY_LIMIT, ownerKey, resHeaders, "STATS_QUERY_RATE_LIMITED");
}

/**
 * 422 `EC-77`（区间非法）。
 *
 * @param field - 字段名
 * @param reason - 机器可读原因
 * @returns oRPC 错误
 */
function rangeInvalid(field: string, reason: string): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.rangeInvalid, {
    message: statsErrors[STATS_ERROR_CODES.rangeInvalid].message,
    data: { field, reason },
  });
}

/**
 * 解析时间戳。
 *
 * @param value - ISO 时间串
 * @param field - 字段名
 * @returns 时间
 */
function parseInstant(value: string, field: string): Date {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw statsParamInvalid(field, "not_timestamp");
  return at;
}

/** 已验证的查询区间 */
export interface QueryRange {
  /** 起点（含） */
  start: Date;
  /** 终点（不含） */
  end: Date;
}

/**
 * 区间对齐与跨度校验。
 *
 * @param start - 起点
 * @param end - 终点
 * @param now - 当前时间
 * @returns 已校验区间
 */
function assertSpan(start: Date, end: Date, now: Date): QueryRange {
  if (start.getTime() % ALIGN_MS !== 0) throw rangeInvalid("periodStart", "not_aligned_5min");
  if (end.getTime() % ALIGN_MS !== 0) throw rangeInvalid("periodEnd", "not_aligned_5min");
  const span = end.getTime() - start.getTime();
  if (span <= 0) throw rangeInvalid("periodEnd", "end_not_after_start");
  if (span > MAX_SPAN_MS) throw rangeInvalid("periodEnd", "span_over_30d");
  if (start.getTime() < now.getTime() - MAX_SPAN_MS) {
    throw rangeInvalid("periodStart", "outside_retention_window");
  }
  return { start, end };
}

/**
 * 校验区间：对齐、顺序、跨度、保留窗口。
 *
 * @param startRaw - `periodStart`
 * @param endRaw - `periodEnd`
 * @param now - 当前时间
 * @returns 已校验区间
 */
export function resolveRange(startRaw: string, endRaw: string, now: Date): QueryRange {
  return assertSpan(parseInstant(startRaw, "periodStart"), parseInstant(endRaw, "periodEnd"), now);
}

/**
 * 解析维度码。
 *
 * @param raw - 请求值（可缺省）
 * @returns 维度码与定义
 */
function resolveDimension(raw: string | undefined): {
  code: StatsDimensionCode;
  def: StatsDimensionDef;
} {
  const code = raw ?? DEFAULT_STATS_DIMENSION;
  if (!isStatsDimensionCode(code)) throw statsParamInvalid("dimension", "unknown_dimension");
  return { code, def: STATS_DIMENSIONS[code] };
}

/**
 * 主体桶键。
 *
 * @param caller - 调用方
 * @returns 频控键
 */
function principalKey(caller: StatsCaller): string {
  if (caller.device !== null) return `dev:${caller.device.deviceId}`;
  return `acct:${caller.app?.userId ?? "unknown"}`;
}

/**
 * 查询视角内的设备总数。
 *
 * @param resolved - 已解析范围
 * @returns `deviceCount`
 */
async function resolveDeviceCount(resolved: ResolvedScope): Promise<number> {
  if (resolved.accountId === null) return resolved.deviceCount;
  return Math.max(resolved.deviceCount, await countAccountDevices(resolved.accountId));
}

/**
 * 账号级域名维度的匿名门槛。
 *
 * @param resolved - 已解析范围
 * @param containsDomain - 维度是否含域名
 */
function assertKAnonymity(resolved: ResolvedScope, containsDomain: boolean): void {
  if (resolved.scope !== "account" || !containsDomain) return;
  if (resolved.consentedDeviceCount >= DOMAIN_K_ANONYMITY) return;
  throw consentRequired({
    consentedDeviceCount: resolved.consentedDeviceCount,
    domainKAnonymity: DOMAIN_K_ANONYMITY,
    reason: "k_below_threshold",
  });
}

/**
 * 删除进行中门禁。
 *
 * @param resolved - 已解析范围
 * @param now - 当前时间
 */
async function assertNoActivePurge(resolved: ResolvedScope, now: Date): Promise<void> {
  const active = await findActivePurge({
    accountId: resolved.accountId,
    ownerKey: resolved.ownerKey,
    deviceIds: resolved.deviceIds,
    now,
  });
  if (active !== null) throw purgeInProgress(active.effectiveAt.toISOString());
}

/**
 * 读取区间行。
 *
 * @param resolved - 已解析范围
 * @param range - 已校验区间
 * @returns 周期行
 */
async function loadRows(resolved: ResolvedScope, range: QueryRange): Promise<StatsPeriodRow[]> {
  if (resolved.deviceIds.length === 0) return [];
  return listStatsPeriods({ deviceIds: resolved.deviceIds, from: range.start, to: range.end });
}

/**
 * 明细抑制原因。
 *
 * @param def - 维度定义
 * @param scopeSuppressed - 是否因视角抑制
 * @returns 抑制原因
 */
function suppressedReasonOf(
  def: StatsDimensionDef,
  scopeSuppressed: boolean,
): "policyScope" | "not_instrumented" | null {
  if (scopeSuppressed) return "policyScope";
  return def.available ? null : "not_instrumented";
}

/**
 * 组装明细。
 *
 * @param rows - 周期行
 * @param code - 维度码
 * @param def - 维度定义
 * @param limit - 条数上限
 * @param scopeSuppressed - 是否因视角抑制
 * @returns 明细
 */
function buildItems(
  rows: readonly StatsPeriodRow[],
  code: StatsDimensionCode,
  def: StatsDimensionDef,
  limit: number,
  scopeSuppressed: boolean,
): StatsDimensionItem[] {
  if (!def.available || scopeSuppressed) return [];
  return buildDimensionItems(rows, code, limit);
}

/** 统计查询处理器 */
export const statsQueryProcedures = {
  queryAggregate: impl.queryAggregate.handler(async ({ input, context }) => {
    const caller: StatsCaller = { app: context.app, device: context.device };
    guardRate(principalKey(caller), context.resHeaders);

    const { code: dimension, def } = resolveDimension(input.dimension);
    const now = new Date();
    const range = resolveRange(input.periodStart, input.periodEnd, now);
    const resolved = await resolveQueryScope(caller, input);

    const containsDomain = dimensionContainsDomain(dimension);
    assertKAnonymity(resolved, containsDomain);
    await assertNoActivePurge(resolved, now);

    const rows = await loadRows(resolved, range);
    const summary: StatsSummary = summarizeStats(rows, {
      periodStart: range.start,
      periodEnd: range.end,
    });
    const scopeSuppressed = resolved.suppressed === "policyScope" && containsDomain;
    const limit = input.limit ?? DEFAULT_ITEMS;

    return {
      scope: resolved.scope,
      dimension,
      periodStart: range.start.toISOString(),
      periodEnd: range.end.toISOString(),
      summary,
      items: buildItems(rows, dimension, def, limit, scopeSuppressed),
      suppressedReason: suppressedReasonOf(def, scopeSuppressed),
      sampleInsufficient: false as const,
      consentedDeviceCount: resolved.consentedDeviceCount,
      deviceCount: await resolveDeviceCount(resolved),
      histBasis: "utc_hour" as const,
      domainKAnonymity: DOMAIN_K_ANONYMITY,
      classificationVersion: null,
      purgeEta: null,
    };
  }),
};
