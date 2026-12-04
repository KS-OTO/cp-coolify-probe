/**
 * 查询侧聚合单测（P3-02）：汇总、维度合并、明细排序。
 *
 * 三条如实口径：`p50`/`p95`/`blockedDomains`/`gafamQueries` 无上行来源 → `null`；
 * `dnssecQueries` 契约恒 `null`；`d06`/`d10` 不可用 → 空明细。
 */
import { describe, expect, it } from "bun:test";

import {
  buildDimensionItems,
  countBlockedQueries,
  countDistinctDomains,
  dimensionCounts,
  encryptedShareOf,
  summarizeStats,
  sumTotalQueries,
  toItems,
  type StatsAggregateRow,
} from "@/lib/contract/stats-aggregation";
import type { Dimensions, DomainCount } from "@/lib/contract/stats-shape";

/** 24 槽全 0 直方图 */
function emptyHist(): number[] {
  return Array.from<number>({ length: 24 }).fill(0);
}

/** 构造一行（缺省段为空） */
function makeRow(overrides: {
  at: string;
  total: number;
  blocked?: number;
  encrypted?: number;
  domains?: DomainCount[];
  hist?: Record<number, number>;
  sections?: Partial<Dimensions>;
}): StatsAggregateRow {
  const hist = emptyHist();
  for (const [index, value] of Object.entries(overrides.hist ?? {})) hist[Number(index)] = value;
  const dimensions: Dimensions = {
    blockReason: { none: overrides.total - (overrides.blocked ?? 0), entry: overrides.blocked ?? 0 },
    encryptedShare: {
      system: overrides.total - (overrides.encrypted ?? 0),
      encrypted: overrides.encrypted ?? 0,
    },
    ...overrides.sections,
  };
  return {
    periodStart: new Date(overrides.at),
    totalQueries: overrides.total,
    p50Hist: hist,
    dimensions,
    protocolShare: { system: 0.9, encrypted: 0.1 },
    topDomains: overrides.domains ?? [],
  };
}

const RANGE = {
  periodStart: new Date("2026-11-20T00:00:00.000Z"),
  periodEnd: new Date("2026-11-20T02:00:00.000Z"),
};

describe("查询侧聚合", () => {
  it("总数、去重域名、被拦截数", () => {
    const rows = [
      makeRow({
        at: "2026-11-20T00:00:00.000Z",
        total: 10,
        blocked: 4,
        domains: [
          { domain: "a.example", count: 6 },
          { domain: "b.example", count: 4 },
        ],
      }),
      makeRow({
        at: "2026-11-20T00:05:00.000Z",
        total: 5,
        blocked: 1,
        domains: [
          { domain: "a.example", count: 3 },
          { domain: "c.example", count: 2 },
        ],
      }),
    ];
    expect(sumTotalQueries(rows)).toBe(15);
    expect(countDistinctDomains(rows)).toBe(3);
    expect(countBlockedQueries(rows)).toBe(5);
  });

  it("被拦截数不为负（上行 blockReason 异常时夹到 0）", () => {
    const rows = [makeRow({ at: "2026-11-20T00:00:00.000Z", total: 2, blocked: -3 })];
    expect(countBlockedQueries(rows)).toBe(0);
  });

  it("加密占比保留四位小数，总数为 0 时为 0", () => {
    const rows = [
      makeRow({ at: "2026-11-20T00:00:00.000Z", total: 3, encrypted: 1 }),
      makeRow({ at: "2026-11-20T00:05:00.000Z", total: 1, encrypted: 1 }),
    ];
    expect(encryptedShareOf(rows)).toBe(0.5);
    const odd = [makeRow({ at: "2026-11-20T00:00:00.000Z", total: 3, encrypted: 1 })];
    expect(encryptedShareOf(odd)).toBe(0.3333);
    const zero = [makeRow({ at: "2026-11-20T00:00:00.000Z", total: 0 })];
    expect(encryptedShareOf(zero)).toBe(0);
  });

  it("域名类维度合并 Top 域名计数", () => {
    const rows = [
      makeRow({ at: "2026-11-20T00:00:00.000Z", total: 4, domains: [{ domain: "a.example", count: 3 }] }),
      makeRow({
        at: "2026-11-20T00:05:00.000Z",
        total: 4,
        domains: [
          { domain: "a.example", count: 2 },
          { domain: "b.example", count: 1 },
        ],
      }),
    ];
    for (const code of ["d01", "d02", "d03"] as const) {
      const counts = dimensionCounts(rows, code);
      expect(counts.get("a.example"), code).toBe(5);
      expect(counts.get("b.example"), code).toBe(1);
    }
  });

  it("枚举维度合并对应段（d04/d05/d07/d08/d09）", () => {
    const rows = [
      makeRow({
        at: "2026-11-20T00:00:00.000Z",
        total: 4,
        sections: {
          destinationCountry: { CN: 3 },
          qtypeMix: { A: 3, HTTPS: 1 },
          rcodeMix: { NOERROR: 4 },
        },
      }),
      makeRow({
        at: "2026-11-20T00:05:00.000Z",
        total: 2,
        sections: {
          destinationCountry: { CN: 1, US: 1 },
          qtypeMix: { A: 2 },
          rcodeMix: { NOERROR: 1, NXDOMAIN: 1 },
        },
      }),
    ];
    expect(dimensionCounts(rows, "d04").get("entry")).toBe(0 + 0);
    expect(dimensionCounts(rows, "d04").get("none")).toBe(6);
    expect(dimensionCounts(rows, "d05").get("CN")).toBe(4);
    expect(dimensionCounts(rows, "d05").get("US")).toBe(1);
    expect(dimensionCounts(rows, "d07").get("A")).toBe(5);
    expect(dimensionCounts(rows, "d08").get("NXDOMAIN")).toBe(1);
    expect(dimensionCounts(rows, "d09").get("encrypted")).toBe(0);
  });

  it("d11 逐槽求和且键为槽位号字符串", () => {
    const rows = [
      makeRow({ at: "2026-11-20T00:00:00.000Z", total: 3, hist: { 0: 2, 23: 1 } }),
      makeRow({ at: "2026-11-20T00:05:00.000Z", total: 2, hist: { 0: 1, 12: 1 } }),
    ];
    const counts = dimensionCounts(rows, "d11");
    expect(counts.get("0")).toBe(3);
    expect(counts.get("12")).toBe(1);
    expect(counts.get("23")).toBe(1);
    expect(counts.size).toBe(24);
  });

  it("d06/d10 无来源 → 空计数表与空明细", () => {
    const rows = [makeRow({ at: "2026-11-20T00:00:00.000Z", total: 5 })];
    expect(dimensionCounts(rows, "d06").size).toBe(0);
    expect(dimensionCounts(rows, "d10").size).toBe(0);
    expect(buildDimensionItems(rows, "d06", 10)).toEqual([]);
    expect(buildDimensionItems(rows, "d10", 10)).toEqual([]);
  });

  it("明细降序、同值按键升序、过滤 0、按 limit 截断并算占比", () => {
    const counts = new Map([
      ["b", 5],
      ["a", 5],
      ["c", 10],
      ["z", 0],
    ]);
    const items = toItems(counts, 20, 2);
    expect(items).toEqual([
      { key: "c", count: 10, share: 0.5 },
      { key: "a", count: 5, share: 0.25 },
    ]);
    expect(toItems(new Map([["a", 1]]), 0, 10)).toEqual([{ key: "a", count: 1, share: 0 }]);
  });

  it("summary 如实返回 null 项，直方图和等于总数", () => {
    const rows = [
      makeRow({ at: "2026-11-20T00:00:00.000Z", total: 30, hist: { 0: 30 } }),
      makeRow({ at: "2026-11-20T01:00:00.000Z", total: 10, hist: { 3: 10 } }),
    ];
    const summary = summarizeStats(rows, RANGE);
    expect(summary.totalQueries).toBe(40);
    expect(summary.blockedDomains).toBeNull();
    expect(summary.p50).toBeNull();
    expect(summary.p95).toBeNull();
    expect(summary.gafamQueries).toBeNull();
    expect(summary.dnssecQueries).toBeNull();
    expect(summary.histBucketWidth).toBe("1h");
    expect(summary.p50Hist).toEqual([30, 10]);
    expect(summary.p50Hist.reduce((acc, value) => acc + value, 0)).toBe(40);
  });

  it("跨度 >48h 时 summary 用日间隔", () => {
    const rows = [makeRow({ at: "2026-11-20T00:00:00.000Z", total: 7 })];
    const summary = summarizeStats(rows, {
      periodStart: new Date("2026-11-01T00:00:00.000Z"),
      periodEnd: new Date("2026-11-20T00:00:00.000Z"),
    });
    expect(summary.histBucketWidth).toBe("1d");
    expect(summary.p50Hist.length).toBe(19);
  });

  it("buildDimensionItems 只对可用维度出明细", () => {
    const rows = [
      makeRow({ at: "2026-11-20T00:00:00.000Z", total: 10, domains: [{ domain: "a.example", count: 10 }] }),
    ];
    expect(buildDimensionItems(rows, "d01", 10)).toEqual([{ key: "a.example", count: 10, share: 1 }]);
    expect(buildDimensionItems(rows, "d11", 3).length).toBeLessThanOrEqual(3);
  });
});
