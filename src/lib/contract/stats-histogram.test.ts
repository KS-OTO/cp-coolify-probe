/**
 * 查询侧直方图折算单测（P3-02）：槽宽选择、槽数、槽位映射。
 *
 * 契约 C-31：上传侧固定 24 槽，查询侧跨度 ≤48 h 用 `1h`，>48 h 用 `1d`。
 */
import { describe, expect, it } from "bun:test";

import {
  DAY_MS,
  HIST_BUCKET_DAY,
  HIST_BUCKET_HOUR,
  HOUR_MS,
  MAX_DAY_SLOTS,
  MAX_HOUR_SLOTS,
  buildHistogram,
  histBucketMs,
  histSlotCount,
  resolveHistBucketWidth,
} from "@/lib/contract/stats-histogram";

/** 构造一行（24 槽全 0，指定槽位与值） */
function row(
  at: string,
  slots: Record<number, number> = {},
): {
  periodStart: Date;
  p50Hist: number[];
} {
  const hist = Array.from<number>({ length: 24 }).fill(0);
  for (const [index, value] of Object.entries(slots)) hist[Number(index)] = value;
  return { periodStart: new Date(at), p50Hist: hist };
}

describe("查询侧直方图", () => {
  it("跨度 ≤48h 用小时间隔，>48h 用日间隔", () => {
    expect(resolveHistBucketWidth(48 * HOUR_MS)).toBe(HIST_BUCKET_HOUR);
    expect(resolveHistBucketWidth(48 * HOUR_MS + 1)).toBe(HIST_BUCKET_DAY);
    expect(resolveHistBucketWidth(1 * HOUR_MS)).toBe(HIST_BUCKET_HOUR);
  });

  it("槽宽毫秒与上限", () => {
    expect(histBucketMs(HIST_BUCKET_HOUR)).toBe(HOUR_MS);
    expect(histBucketMs(HIST_BUCKET_DAY)).toBe(DAY_MS);
    expect(MAX_HOUR_SLOTS).toBe(48);
    expect(MAX_DAY_SLOTS).toBe(30);
  });

  it("槽数按对齐起点到区间终点计，并夹在上限内", () => {
    const start = new Date("2026-11-20T00:00:00.000Z");
    const oneHour = { periodStart: start, periodEnd: new Date(start.getTime() + HOUR_MS) };
    expect(histSlotCount(oneHour, HIST_BUCKET_HOUR)).toBe(1);

    const twelveHours = { periodStart: start, periodEnd: new Date(start.getTime() + 12 * HOUR_MS) };
    expect(histSlotCount(twelveHours, HIST_BUCKET_HOUR)).toBe(12);

    const thirtyDays = { periodStart: start, periodEnd: new Date(start.getTime() + 30 * DAY_MS) };
    expect(histSlotCount(thirtyDays, HIST_BUCKET_DAY)).toBe(30);
  });

  it("非法零跨度仍返回 1 槽（调用方另判 422）", () => {
    const empty = {
      periodStart: new Date("2026-11-20T00:00:00.000Z"),
      periodEnd: new Date("2026-11-20T00:00:00.000Z"),
    };
    expect(histSlotCount(empty, HIST_BUCKET_HOUR)).toBe(1);
  });

  it("同一小时内的多行累加到同一槽", () => {
    const rows = [
      row("2026-11-20T00:00:00.000Z", { 0: 3 }),
      row("2026-11-20T00:05:00.000Z", { 1: 4 }),
      row("2026-11-20T00:55:00.000Z", { 11: 5 }),
    ];
    const range = {
      periodStart: new Date("2026-11-20T00:00:00.000Z"),
      periodEnd: new Date("2026-11-20T01:00:00.000Z"),
    };
    expect(buildHistogram(rows, range, HIST_BUCKET_HOUR)).toEqual([12]);
  });

  it("跨小时的行落到各自槽，总和不丢失", () => {
    const rows = [
      row("2026-11-20T00:00:00.000Z", { 0: 2 }),
      row("2026-11-20T01:00:00.000Z", { 0: 3 }),
      row("2026-11-20T02:30:00.000Z", { 0: 5 }),
    ];
    const range = {
      periodStart: new Date("2026-11-20T00:00:00.000Z"),
      periodEnd: new Date("2026-11-20T03:00:00.000Z"),
    };
    const hist = buildHistogram(rows, range, HIST_BUCKET_HOUR);
    expect(hist).toEqual([2, 3, 5]);
    expect(hist.reduce((acc, value) => acc + value, 0)).toBe(10);
  });

  it("日间隔把一天内的所有行折到一个槽", () => {
    const rows = [
      row("2026-11-20T00:00:00.000Z", { 0: 1, 23: 1 }),
      row("2026-11-20T12:00:00.000Z", { 5: 2 }),
      row("2026-11-21T00:00:00.000Z", { 0: 4 }),
    ];
    const range = {
      periodStart: new Date("2026-11-20T00:00:00.000Z"),
      periodEnd: new Date("2026-11-22T00:00:00.000Z"),
    };
    expect(buildHistogram(rows, range, HIST_BUCKET_DAY)).toEqual([4, 4]);
  });
});
