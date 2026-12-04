/**
 * 聚合上传载荷单测（P3-01 / APP API-72 的 V-72-01~V-72-25）。
 *
 * 分流规则是契约的一部分：缺字段 400 `EC-54`、形态/语义 422 `EC-68`、
 * 周期语义 422 `EC-77`、体积 413 `EC-76`。任何一条降级都会让端上处理错。
 */
import { describe, expect, it } from "bun:test";

import { validateAggregatePayload } from "@/lib/contract/stats-aggregate";

/** 服务端当前时刻（固定，保证窗口判定可重现） */
const NOW = new Date("2026-11-20T12:00:00.000Z");

/** 合法周期起点（整 5 分钟对齐） */
const START = "2026-11-20T11:00:00.000Z";

/**
 * 构造合法载荷。
 *
 * @param overrides - 覆盖项（传 `undefined` 表示删除该字段）
 * @returns 请求体
 */
function payload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base: Record<string, unknown> = {
    periodStart: START,
    periodEnd: "2026-11-20T11:05:00.000Z",
    bucketMinutes: 5,
    tzOffsetMinutes: 0,
    totalQueries: 10,
    p50Hist: [10, ...Array.from({ length: 23 }, () => 0)],
    topDomains: [{ domain: "example.com", count: 3 }],
    topIps: [{ ip: "203.0.113.9", count: 2 }],
    dimensions: { blockReason: { none: 10 }, encryptedShare: { system: 8, encrypted: 2 } },
    protocolShare: { system: 0.8, encrypted: 0.2 },
    k: 3,
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete base[key];
    else base[key] = value;
  }
  return base;
}

/**
 * 断言失败并返回违规。
 *
 * @param raw - 请求体
 * @returns 违规对象
 */
function violationOf(raw: Record<string, unknown>): { code: string; field: string; reason: string } {
  const result = validateAggregatePayload(raw, NOW);
  if (result.ok) throw new Error("预期校验失败但通过");
  return result.violation;
}

describe("validateAggregatePayload（信封）", () => {
  it("合法载荷返回归一化结果与字节数", () => {
    const result = validateAggregatePayload(payload(), NOW);
    if (!result.ok) throw new Error(JSON.stringify(result.violation));
    expect(result.payload.periodStart.toISOString()).toBe(START);
    expect(result.payload.k).toBe(3);
    expect(result.payload.truncatedDomains).toBe(false);
    expect(result.bytes).toBeGreaterThan(0);
  });

  it("命中禁止字段 → 422 EC-68 forbidden_field", () => {
    expect(violationOf(payload({ pattern: "ads.*" }))).toEqual({
      code: "EC-68",
      field: "pattern",
      reason: "forbidden_field",
    });
  });

  it("多余字段 → 422 EC-68 unexpected_field", () => {
    expect(violationOf(payload({ deviceId: "dev_01" }))).toEqual({
      code: "EC-68",
      field: "deviceId",
      reason: "unexpected_field",
    });
  });

  it("缺必填字段 → 400 EC-54，并回传全部缺失字段", () => {
    const violation = validateAggregatePayload(payload({ k: undefined, p50Hist: undefined }), NOW);
    if (violation.ok) throw new Error("预期失败");
    expect(violation.violation.code).toBe("EC-54");
    expect(violation.violation.field).toBe("p50Hist");
    expect(violation.violation.data).toEqual({ fields: ["p50Hist", "k"] });
  });

  it("超过 2 MiB → 413 EC-76，data 带体积与条数", () => {
    const huge = Array.from({ length: 3000 }, (_unused, index) => ({
      domain: `${"x".repeat(700)}${index}`,
      count: 1,
    }));
    const violation = validateAggregatePayload(payload({ topDomains: huge }), NOW);
    if (violation.ok) throw new Error("预期失败");
    expect(violation.violation.code).toBe("EC-76");
    expect(violation.violation.data).toMatchObject({ maxBytes: 2 * 1024 * 1024, domainCount: 3000 });
  });
});

describe("validateAggregatePayload（标量）", () => {
  it("桶宽不是 5 → EC-68 bucket_minutes_not_5", () => {
    expect(violationOf(payload({ bucketMinutes: 10 }))).toEqual({
      code: "EC-68",
      field: "bucketMinutes",
      reason: "bucket_minutes_not_5",
    });
  });

  it("时区偏移越界或非 15 倍数 → EC-68 tz_out_of_range", () => {
    expect(violationOf(payload({ tzOffsetMinutes: 845 })).reason).toBe("tz_out_of_range");
    expect(violationOf(payload({ tzOffsetMinutes: 7 })).reason).toBe("tz_out_of_range");
    expect(violationOf(payload({ tzOffsetMinutes: -721 })).reason).toBe("tz_out_of_range");
  });

  it("k 不是 3 → EC-68 k_not_3", () => {
    expect(violationOf(payload({ k: 2 }))).toEqual({
      code: "EC-68",
      field: "k",
      reason: "k_not_3",
    });
  });

  it("总数为负或非整数 → EC-68 negative_or_not_integer", () => {
    expect(violationOf(payload({ totalQueries: -1 })).reason).toBe("negative_or_not_integer");
    expect(violationOf(payload({ totalQueries: 1.5 })).reason).toBe("negative_or_not_integer");
  });

  it("时间不可解析 → EC-68 not_timestamp", () => {
    expect(violationOf(payload({ periodStart: "yesterday" }))).toEqual({
      code: "EC-68",
      field: "periodStart",
      reason: "not_timestamp",
    });
  });

  it("截断标记非布尔 → EC-68 not_boolean", () => {
    expect(violationOf(payload({ truncatedIps: "yes" }))).toEqual({
      code: "EC-68",
      field: "truncatedIps",
      reason: "not_boolean",
    });
  });
});

describe("validateAggregatePayload（周期语义）", () => {
  it("起点未整 5 分钟对齐 → 422 EC-77", () => {
    expect(
      violationOf(payload({ periodStart: "2026-11-20T11:03:00.000Z", periodEnd: "2026-11-20T11:08:00.000Z" })),
    ).toEqual({ code: "EC-77", field: "periodStart", reason: "not_aligned_5min" });
  });

  it("终点不晚于起点 → 422 EC-77 end_not_after_start", () => {
    expect(violationOf(payload({ periodEnd: START })).reason).toBe("end_not_after_start");
  });

  it("跨度超过 24h → 422 EC-77 span_over_24h", () => {
    expect(violationOf(payload({ periodEnd: "2026-11-21T11:05:00.000Z" })).reason).toBe("span_over_24h");
  });

  it("跨客户端日 → 422 EC-77 crosses_client_day", () => {
    const raw = payload({
      periodStart: "2026-11-20T23:55:00.000Z",
      periodEnd: "2026-11-21T00:00:00.000Z",
    });
    expect(violationOf(raw)).toEqual({ code: "EC-77", field: "periodEnd", reason: "crosses_client_day" });
  });

  it("超出 30 天保留窗口 → 422 EC-77 outside_retention_window", () => {
    const raw = payload({
      periodStart: "2026-10-01T00:00:00.000Z",
      periodEnd: "2026-10-01T00:05:00.000Z",
    });
    expect(violationOf(raw)).toEqual({
      code: "EC-77",
      field: "periodStart",
      reason: "outside_retention_window",
    });
  });
});
