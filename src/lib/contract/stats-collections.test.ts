/**
 * 聚合集合族校验单测（P3-01 / APP API-72 的 V-72 集合条款）。
 *
 * 覆盖直方图、协议占比、五段维度、Top 域名、Top IP 五族，以及
 * 「语义违规 422 `EC-77`」与「形态违规 422 `EC-68`」的分流。
 */
import { describe, expect, it } from "bun:test";

import { parseCollections } from "@/lib/contract/stats-collections";

/** 周期总数（与各段求和一致） */
const TOTAL = 10;

/**
 * 构造一组合法的集合字段。
 *
 * @param overrides - 覆盖项
 * @returns 集合字段对象
 */
function collections(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    p50Hist: [TOTAL, ...Array.from({ length: 23 }, () => 0)],
    protocolShare: { system: 0.8, encrypted: 0.2 },
    dimensions: {
      blockReason: { none: TOTAL },
      encryptedShare: { system: 8, encrypted: 2 },
    },
    topDomains: [{ domain: "example.com", count: 3 }],
    topIps: [{ ip: "203.0.113.9", count: 2 }],
    ...overrides,
  };
}

/**
 * 断言解析失败并返回违规。
 *
 * @param raw - 集合字段
 * @returns 违规对象
 */
function violationOf(raw: Record<string, unknown>): { code: string; field: string; reason: string } {
  const result = parseCollections(raw, TOTAL);
  if (result.ok) throw new Error("预期校验失败但通过");
  return result.violation;
}

describe("parseCollections（直方图）", () => {
  it("合法载荷原样返回", () => {
    const result = parseCollections(collections(), TOTAL);
    if (!result.ok) throw new Error(JSON.stringify(result.violation));
    expect(result.value.p50Hist).toHaveLength(24);
    expect(result.value.topDomains).toEqual([{ domain: "example.com", count: 3 }]);
  });

  it("非数组 → EC-68 not_integer_array", () => {
    expect(violationOf(collections({ p50Hist: "x" }))).toEqual({
      code: "EC-68",
      field: "p50Hist",
      reason: "not_integer_array",
    });
  });

  it("槽数不是 24 → EC-68 slot_count_not_24", () => {
    const hist = [TOTAL, ...Array.from({ length: 22 }, () => 0)];
    expect(violationOf(collections({ p50Hist: hist })).reason).toBe("slot_count_not_24");
  });

  it("出现负槽 → EC-68 negative_slot", () => {
    const hist = [TOTAL + 1, -1, ...Array.from({ length: 22 }, () => 0)];
    expect(violationOf(collections({ p50Hist: hist })).reason).toBe("negative_slot");
  });

  it("求和与总数不等 → EC-68 sum_mismatch", () => {
    const hist = [TOTAL - 1, ...Array.from({ length: 23 }, () => 0)];
    expect(violationOf(collections({ p50Hist: hist }))).toEqual({
      code: "EC-68",
      field: "p50Hist",
      reason: "sum_mismatch",
    });
  });
});

describe("parseCollections（协议占比）", () => {
  it("键数不是 2 → EC-68 not_share_object", () => {
    expect(violationOf(collections({ protocolShare: { system: 1 } })).reason).toBe("not_share_object");
    expect(violationOf(collections({ protocolShare: { system: 0.5, encrypted: 0.3, other: 0.2 } })).reason).toBe(
      "not_share_object",
    );
  });

  it("和偏离 1 超过 0.001 → EC-68 sum_not_1", () => {
    expect(violationOf(collections({ protocolShare: { system: 0.5, encrypted: 0.4 } })).reason).toBe("sum_not_1");
  });

  it("和偏离 1 在 0.001 以内视为合规（浮点容差）", () => {
    const result = parseCollections(collections({ protocolShare: { system: 0.7, encrypted: 0.3005 } }), TOTAL);
    expect(result.ok).toBe(true);
  });
});

describe("parseCollections（五段维度）", () => {
  it("出现未知段 → EC-77 unexpected_section", () => {
    const dimensions = { blockReason: { none: TOTAL }, encryptedShare: {}, geohash: {} };
    expect(violationOf(collections({ dimensions }))).toEqual({
      code: "EC-77",
      field: "dimensions.geohash",
      reason: "unexpected_section",
    });
  });

  it("缺少必需段 → EC-77 missing_section", () => {
    expect(violationOf(collections({ dimensions: { blockReason: { none: TOTAL } } }))).toEqual({
      code: "EC-77",
      field: "dimensions.encryptedShare",
      reason: "missing_section",
    });
  });

  it("blockReason 缺 none → EC-68 missing_none", () => {
    const dimensions = { blockReason: { entry: TOTAL }, encryptedShare: { system: 8, encrypted: 2 } };
    expect(violationOf(collections({ dimensions })).reason).toBe("missing_none");
  });

  it("未知维度码 → EC-68 unknown_code", () => {
    const dimensions = { blockReason: { none: TOTAL, sandbox: 0 }, encryptedShare: {} };
    expect(violationOf(collections({ dimensions })).reason).toBe("unknown_code");
  });

  it("段内求和与总数不等 → EC-77 section_sum_mismatch", () => {
    const dimensions = { blockReason: { none: TOTAL - 1 }, encryptedShare: {} };
    expect(violationOf(collections({ dimensions }))).toEqual({
      code: "EC-77",
      field: "dimensions.blockReason",
      reason: "section_sum_mismatch",
    });
  });

  it("目的国家段按 alpha-2 大写校验，可选段缺省即 not_instrumented", () => {
    const dimensions = {
      blockReason: { none: TOTAL },
      encryptedShare: { system: 8, encrypted: 2 },
      destinationCountry: { CN: TOTAL },
    };
    const ok = parseCollections(collections({ dimensions }), TOTAL);
    if (!ok.ok) throw new Error(JSON.stringify(ok.violation));
    expect(ok.value.dimensions.destinationCountry).toEqual({ CN: TOTAL });
    expect(ok.value.dimensions.qtypeMix).toBeUndefined();

    const bad = {
      blockReason: { none: TOTAL },
      encryptedShare: { system: 8, encrypted: 2 },
      destinationCountry: { cn: TOTAL },
    };
    expect(violationOf(collections({ dimensions: bad })).reason).toBe("unknown_code");
  });
});

describe("parseCollections（Top 域名 / Top IP）", () => {
  it("非数组 → EC-68 not_array", () => {
    expect(violationOf(collections({ topDomains: {} })).reason).toBe("not_array");
    expect(violationOf(collections({ topIps: "x" })).reason).toBe("not_array");
  });

  it("超过 3000 项 → EC-68 over_max_domains / over_max_ips", () => {
    const manyDomains = Array.from({ length: 3001 }, (_unused, index) => ({
      domain: `d${index}.example.com`,
      count: 1,
    }));
    expect(violationOf(collections({ topDomains: manyDomains }))).toEqual({
      code: "EC-68",
      field: "topDomains",
      reason: "over_max_domains",
    });
    const manyIps = Array.from({ length: 3001 }, () => ({ ip: "203.0.113.9", count: 1 }));
    expect(violationOf(collections({ topIps: manyIps })).reason).toBe("over_max_ips");
  });

  it("count 为 0 或负 → EC-68 count_below_1", () => {
    expect(violationOf(collections({ topDomains: [{ domain: "a.com", count: 0 }] })).reason).toBe("count_below_1");
    expect(violationOf(collections({ topIps: [{ ip: "1.1.1.1", count: -1 }] })).reason).toBe("count_below_1");
  });

  it("域名必须已规范化（小写、无尾点）→ 否则 EC-68 domain_not_normalized", () => {
    expect(violationOf(collections({ topDomains: [{ domain: "Example.com", count: 1 }] })).reason).toBe(
      "domain_not_normalized",
    );
    expect(violationOf(collections({ topDomains: [{ domain: "example.com.", count: 1 }] })).reason).toBe(
      "domain_not_normalized",
    );
  });

  it("IP 必须可解析 → 否则 EC-68 bad_ip", () => {
    expect(violationOf(collections({ topIps: [{ ip: "999.1.1.1", count: 1 }] })).reason).toBe("bad_ip");
    const ok = parseCollections(collections({ topIps: [{ ip: "2001:db8::1", count: 1 }] }), TOTAL);
    expect(ok.ok).toBe(true);
  });
});
