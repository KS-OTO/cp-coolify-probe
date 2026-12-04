/**
 * 统计查询侧聚合（API-73）：把若干 5 分钟周期行折算为 `summary` 与维度 `items`。
 *
 * @remarks 只做纯计算，不碰 IO，便于单测穷举。三条如实口径（写入
 * `docs/requirements/app-v2-api-integration-plan.md`，并提交 APP 裁定）：
 * 1. `p50`/`p95` 与 `blockedDomains` 在 API-72 上行字段中无来源，返回 `null` 而非 0；
 * 2. `gafamQueries`/`classificationVersion` 需 CP 侧 GAFAM 归类表，当前无真源 → `null`；
 * 3. `dnssecQueries` 契约恒 `null`。
 */

import {
  isStatsDimensionCode,
  STATS_DIMENSIONS,
  type StatsDimensionCode,
} from "@/lib/contract/stats-dimensions";
import {
  buildHistogram,
  type HistBucketWidth,
  type HistogramRange,
  resolveHistBucketWidth,
} from "@/lib/contract/stats-histogram";
import type { Dimensions, DomainCount } from "@/lib/contract/stats-shape";

/** 参与聚合的行（`stats_periods` 的读取投影） */
export interface StatsAggregateRow {
  /** 周期起点 */
  periodStart: Date;
  /** 周期查询总数 */
  totalQueries: number;
  /** 上行 24 槽 */
  p50Hist: number[];
  /** 五段维度 */
  dimensions: Dimensions;
  /** 协议占比 */
  protocolShare: { system: number; encrypted: number };
  /** Top 域名 */
  topDomains: DomainCount[];
}

/** 查询响应 `summary` */
export interface StatsSummary {
  /** 查询总量 */
  totalQueries: number;
  /** 去重解析域名数（`d02` 口径，全部 Top 域名去重计数） */
  resolvedDomains: number | null;
  /** 去重拦截域名数（上行无来源，恒 `null`） */
  blockedDomains: number | null;
  /** 被拦截查询数（`totalQueries - blockReason.none`） */
  blockedQueries: number;
  /** 时延中位数（上行无来源，恒 `null`） */
  p50: number | null;
  /** 时延 P95（上行无来源，恒 `null`） */
  p95: number | null;
  /** 按查询侧槽宽折算的直方图（和为 `totalQueries`） */
  p50Hist: number[];
  /** 槽宽（`1h` / `1d`） */
  histBucketWidth: HistBucketWidth;
  /** 加密占比（0~1，四位小数） */
  encryptedShare: number;
  /** GAFAM 查询数（无归类真源，恒 `null`） */
  gafamQueries: number | null;
  /** DNSSEC 查询数（契约恒 `null`） */
  dnssecQueries: null;
}

/** 维度明细项 */
export interface StatsDimensionItem {
  /** 维度键（域名 / 枚举码 / 槽位号） */
  key: string;
  /** 计数 */
  count: number;
  /** 占比（四位小数） */
  share: number;
}

/** 槽数（上行固定 24） */
const UPLINK_SLOTS = 24;

/**
 * 累加一行的总数。
 *
 * @param rows - 行集合
 * @returns 查询总量
 */
export function sumTotalQueries(rows: readonly StatsAggregateRow[]): number {
  return rows.reduce((acc, row) => acc + row.totalQueries, 0);
}

/**
 * 去重域名数（`topDomains` 的键集合大小）。
 *
 * @param rows - 行集合
 * @returns 去重域名个数
 */
export function countDistinctDomains(rows: readonly StatsAggregateRow[]): number {
  const seen = new Set<string>();
  for (const row of rows) {
    for (const item of row.topDomains) seen.add(item.domain);
  }
  return seen.size;
}

/**
 * 被拦截查询数：总数减去 `blockReason.none`。
 *
 * @param rows - 行集合
 * @returns 被拦截查询数
 */
export function countBlockedQueries(rows: readonly StatsAggregateRow[]): number {
  let blocked = 0;
  for (const row of rows) blocked += row.totalQueries - (row.dimensions.blockReason.none ?? 0);
  return Math.max(0, blocked);
}

/**
 * 加密查询占比（四位小数）。
 *
 * @param rows - 行集合
 * @returns 0~1 的小数
 */
export function encryptedShareOf(rows: readonly StatsAggregateRow[]): number {
  const total = sumTotalQueries(rows);
  if (total === 0) return 0;
  const encrypted = rows.reduce(
    (acc, row) => acc + (row.dimensions.encryptedShare.encrypted ?? 0),
    0,
  );
  return Number((encrypted / total).toFixed(4));
}

/**
 * 合并某一维度段的计数。
 *
 * @param rows - 行集合
 * @param pick - 从行取段
 * @returns 键 → 计数
 */
function mergeSection(
  rows: readonly StatsAggregateRow[],
  pick: (row: StatsAggregateRow) => Record<string, number> | undefined,
): Map<string, number> {
  const merged = new Map<string, number>();
  for (const row of rows) {
    const section = pick(row);
    if (section === undefined) continue;
    for (const [key, value] of Object.entries(section)) {
      merged.set(key, (merged.get(key) ?? 0) + value);
    }
  }
  return merged;
}

/**
 * 合并 Top 域名计数。
 *
 * @param rows - 行集合
 * @returns 域名 → 计数
 */
function mergeDomains(rows: readonly StatsAggregateRow[]): Map<string, number> {
  const merged = new Map<string, number>();
  for (const row of rows) {
    for (const item of row.topDomains) {
      merged.set(item.domain, (merged.get(item.domain) ?? 0) + item.count);
    }
  }
  return merged;
}

/**
 * 时段分布：24 槽逐槽求和，键为槽位号字符串。
 *
 * @param rows - 行集合
 * @returns 槽位号 → 计数
 */
function mergeSlots(rows: readonly StatsAggregateRow[]): Map<string, number> {
  const merged = new Map<string, number>();
  for (let index = 0; index < UPLINK_SLOTS; index += 1) {
    let count = 0;
    for (const row of rows) count += row.p50Hist[index] ?? 0;
    merged.set(String(index), count);
  }
  return merged;
}

/**
 * 维度码 → 计数集合。
 *
 * @param rows - 行集合
 * @param code - 维度码
 * @returns 键 → 计数（不可用维度返回空表）
 */
export function dimensionCounts(
  rows: readonly StatsAggregateRow[],
  code: StatsDimensionCode,
): Map<string, number> {
  if (isDomainDimension(code)) return mergeDomains(rows);
  return sectionCounts(rows, code);
}

/** 域名维度码 */
function isDomainDimension(code: StatsDimensionCode): code is "d01" | "d02" | "d03" {
  return code === "d01" || code === "d02" || code === "d03";
}

/** 五段维度聚合 */
function sectionCounts(
  rows: readonly StatsAggregateRow[],
  code: Exclude<StatsDimensionCode, "d01" | "d02" | "d03">,
): Map<string, number> {
  if (code === "d11") return mergeSlots(rows);
  const selectors: Partial<
    Record<typeof code, (row: StatsAggregateRow) => Record<string, number> | undefined>
  > = {
    d04: (row) => row.dimensions.blockReason,
    d05: (row) => row.dimensions.destinationCountry,
    d07: (row) => row.dimensions.qtypeMix,
    d08: (row) => row.dimensions.rcodeMix,
    d09: (row) => row.dimensions.encryptedShare,
  };
  const select = selectors[code];
  return select ? mergeSection(rows, select) : new Map<string, number>();
}

/**
 * 把计数表转为降序 `items`。
 *
 * @param counts - 键 → 计数
 * @param total - 占比分母（查询总量）
 * @param limit - 条数上限（1~50）
 * @returns 明细项
 */
export function toItems(
  counts: Map<string, number>,
  total: number,
  limit: number,
): StatsDimensionItem[] {
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .toSorted((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([key, count]) => ({
      key,
      count,
      share: total === 0 ? 0 : Number((count / total).toFixed(4)),
    }));
}

/**
 * 生成 `summary`。
 *
 * @param rows - 行集合
 * @param range - 查询区间
 * @returns 汇总对象（含槽宽）
 */
export function summarizeStats(
  rows: readonly StatsAggregateRow[],
  range: HistogramRange,
): StatsSummary {
  const totalQueries = sumTotalQueries(rows);
  const width = resolveHistBucketWidth(range.periodEnd.getTime() - range.periodStart.getTime());
  return {
    totalQueries,
    resolvedDomains: countDistinctDomains(rows),
    blockedDomains: null,
    blockedQueries: countBlockedQueries(rows),
    p50: null,
    p95: null,
    p50Hist: buildHistogram(rows, range, width),
    histBucketWidth: width,
    encryptedShare: encryptedShareOf(rows),
    gafamQueries: null,
    dnssecQueries: null,
  };
}

/**
 * 生成某维度码的 `items`。
 *
 * @param rows - 行集合
 * @param code - 维度码
 * @param limit - 条数上限
 * @returns 明细项（不可用维度为空数组）
 */
export function buildDimensionItems(
  rows: readonly StatsAggregateRow[],
  code: StatsDimensionCode,
  limit: number,
): StatsDimensionItem[] {
  if (!isStatsDimensionCode(code) || !STATS_DIMENSIONS[code].available) return [];
  return toItems(dimensionCounts(rows, code), sumTotalQueries(rows), limit);
}
