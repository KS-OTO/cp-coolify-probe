/**
 * 统计维度码表单测（P3-02）：码表封闭、域名类维度、可用性。
 *
 * 真源：APP `04_统计与隐私.md:57-77`、`08_接口_契约_错误码.md:1166-1180`。
 */
import { describe, expect, it } from "bun:test";

import {
  DEFAULT_STATS_DIMENSION,
  DOMAIN_DIMENSIONS,
  STATS_DIMENSIONS,
  STATS_DIMENSION_CODES,
  dimensionContainsDomain,
  isStatsDimensionCode,
} from "@/lib/contract/stats-dimensions";

describe("统计维度码", () => {
  it("码表恰为 d01~d11 且顺序稳定", () => {
    expect(STATS_DIMENSION_CODES).toEqual([
      "d01",
      "d02",
      "d03",
      "d04",
      "d05",
      "d06",
      "d07",
      "d08",
      "d09",
      "d10",
      "d11",
    ]);
    expect(DEFAULT_STATS_DIMENSION).toBe("d01");
  });

  it("域名类维度只有 d01/d02/d03 且都要求 k≥3", () => {
    expect(DOMAIN_DIMENSIONS).toEqual(["d01", "d02", "d03"]);
    for (const code of DOMAIN_DIMENSIONS) {
      expect(STATS_DIMENSIONS[code].containsDomain).toBe(true);
      expect(STATS_DIMENSIONS[code].requiresKAnonymity).toBe(true);
    }
  });

  it("非域名维度不含域名且无 k 门槛", () => {
    for (const code of STATS_DIMENSION_CODES) {
      if (DOMAIN_DIMENSIONS.includes(code)) continue;
      expect(STATS_DIMENSIONS[code].containsDomain, code).toBe(false);
      expect(STATS_DIMENSIONS[code].requiresKAnonymity, code).toBe(false);
    }
  });

  it("d06/d10 在 v2.0 不可用（无上行来源）", () => {
    const unavailable = STATS_DIMENSION_CODES.filter((code) => !STATS_DIMENSIONS[code].available);
    expect(unavailable).toEqual(["d06", "d10"]);
  });

  it("码识别只认已知码", () => {
    expect(isStatsDimensionCode("d01")).toBe(true);
    expect(isStatsDimensionCode("d11")).toBe(true);
    expect(isStatsDimensionCode("d12")).toBe(false);
    expect(isStatsDimensionCode("D01")).toBe(false);
    expect(isStatsDimensionCode("domain")).toBe(false);
  });

  it("dimensionContainsDomain 与码表一致", () => {
    for (const code of STATS_DIMENSION_CODES) {
      expect(dimensionContainsDomain(code), code).toBe(STATS_DIMENSIONS[code].containsDomain);
    }
  });
});
