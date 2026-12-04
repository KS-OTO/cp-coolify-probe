/**
 * 查询侧直方图折算（C-31：**仅查询侧**改槽宽）。
 *
 * @remarks 上传侧固定「周期等分 24 槽」（API-72），查询侧按跨度重建槽：
 * 跨度 ≤48 h → `1h`（≤48 槽）；>48 h → `1d`（≤30 槽）。同一请求内不得混用两种槽宽，
 * 跨宽合并由调用方拒绝（`422 EC-77` + `reason=hist_width_mismatch`）。
 * 5 分钟桶不会跨小时边界（60 / 5 = 12），因此每行恰好落入一个目标槽。
 */

/** 一小时（毫秒） */
export const HOUR_MS = 3_600_000;
/** 一天（毫秒） */
export const DAY_MS = 86_400_000;
/** 小时槽上限（≤48 h 跨度） */
export const MAX_HOUR_SLOTS = 48;
/** 日槽上限（>48 h 跨度） */
export const MAX_DAY_SLOTS = 30;
/** 槽宽取值：小时 */
export const HIST_BUCKET_HOUR = "1h";
/** 槽宽取值：日 */
export const HIST_BUCKET_DAY = "1d";

/** 槽宽 */
export type HistBucketWidth = typeof HIST_BUCKET_HOUR | typeof HIST_BUCKET_DAY;

/** 参与折算了直方图的最小行形状 */
export interface HistogramRow {
  /** 周期起点（5 分钟对齐） */
  periodStart: Date;
  /** 上行的 24 槽计数 */
  p50Hist: number[];
}

/** 查询区间 */
export interface HistogramRange {
  /** 区间起点（含） */
  periodStart: Date;
  /** 区间终点（不含） */
  periodEnd: Date;
}

/**
 * 按跨度选槽宽。
 *
 * @param spanMs - 跨度（毫秒）
 * @returns `1h` 或 `1d`
 */
export function resolveHistBucketWidth(spanMs: number): HistBucketWidth {
  return spanMs <= 2 * DAY_MS ? HIST_BUCKET_HOUR : HIST_BUCKET_DAY;
}

/**
 * 槽宽对应毫秒。
 *
 * @param width - 槽宽
 * @returns 毫秒数
 */
export function histBucketMs(width: HistBucketWidth): number {
  return width === HIST_BUCKET_HOUR ? HOUR_MS : DAY_MS;
}

/**
 * 槽数：从对齐后的起点到区间终点的整槽数，上限 48 / 30。
 *
 * @param range - 查询区间
 * @param width - 槽宽
 * @returns 槽数（≥1）
 */
export function histSlotCount(range: HistogramRange, width: HistBucketWidth): number {
  const bucket = histBucketMs(width);
  const aligned = Math.floor(range.periodStart.getTime() / bucket) * bucket;
  const slots = Math.ceil((range.periodEnd.getTime() - aligned) / bucket);
  const max = width === HIST_BUCKET_HOUR ? MAX_HOUR_SLOTS : MAX_DAY_SLOTS;
  return Math.max(1, Math.min(max, slots));
}

/**
 * 把各行 24 槽折算到查询侧槽宽。
 *
 * @param rows - 区间内的行
 * @param range - 查询区间
 * @param width - 槽宽
 * @returns 槽计数数组（长度 = 槽数，和为各行槽值之和）
 */
export function buildHistogram(
  rows: readonly HistogramRow[],
  range: HistogramRange,
  width: HistBucketWidth,
): number[] {
  const bucket = histBucketMs(width);
  const aligned = Math.floor(range.periodStart.getTime() / bucket) * bucket;
  const slots = histSlotCount(range, width);
  const out = Array.from<number>({ length: slots }).fill(0);
  for (const row of rows) {
    const index = Math.min(
      slots - 1,
      Math.max(0, Math.floor((row.periodStart.getTime() - aligned) / bucket)),
    );
    out[index] = (out[index] ?? 0) + row.p50Hist.reduce((acc, value) => acc + value, 0);
  }
  return out;
}
