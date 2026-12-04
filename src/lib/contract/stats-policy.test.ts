/**
 * 统计上行边界常量单测（P3-01 / APP API-71）。
 *
 * 这些常量是端上唯一允许引用的合规陈述来源，任何封闭集合被悄悄放宽
 * 都会让「多一个字段即整批拒发」的承诺失效，故逐条锁死形状与成员数。
 */
import { describe, expect, it } from "bun:test";

import {
  ALLOWED_AGGREGATE_FIELDS,
  BUCKET_MINUTES,
  COUNTRY_CODE_PATTERN,
  DEFAULT_RETENTION,
  DIMENSION_CODES,
  DIMENSION_SECTIONS,
  DOMAIN_K_ANONYMITY,
  FORBIDDEN_FIELDS,
  HIST_SLOTS,
  isKnownDimensionCode,
  RETENTION_OPTIONS,
  STATS_CONSENT_VERSION,
  STATS_POLICY_VERSION,
  STATS_RETENTION_DAYS,
  STATS_UPLOAD_LIMITS,
} from "@/lib/contract/stats-policy";

describe("stats-policy（API-71 上行边界）", () => {
  it("白名单 13 项、禁止字段 14 项，且两者不相交", () => {
    expect(ALLOWED_AGGREGATE_FIELDS).toHaveLength(13);
    expect(FORBIDDEN_FIELDS).toHaveLength(14);
    const allowed = new Set<string>(ALLOWED_AGGREGATE_FIELDS);
    expect(FORBIDDEN_FIELDS.filter((field) => allowed.has(field))).toEqual([]);
  });

  it("qtypeMix/rcodeMix 不是顶层字段（只在 dimensions 下）", () => {
    const allowed = ALLOWED_AGGREGATE_FIELDS as readonly string[];
    expect(allowed).not.toContain("qtypeMix");
    expect(allowed).not.toContain("rcodeMix");
    expect(DIMENSION_SECTIONS as readonly string[]).toEqual(expect.arrayContaining(["qtypeMix", "rcodeMix"]));
  });

  it("保留四档、默认 d7、匿名门槛 3、云端保留 30 天、桶宽 5 分钟 / 24 槽", () => {
    expect([...RETENTION_OPTIONS]).toEqual(["d1", "d7", "d14", "d30"]);
    expect(DEFAULT_RETENTION).toBe("d7");
    expect(DOMAIN_K_ANONYMITY).toBe(3);
    expect(STATS_RETENTION_DAYS).toBe(30);
    expect(BUCKET_MINUTES).toBe(5);
    expect(HIST_SLOTS).toBe(24);
  });

  it("上传上限五项为冻结口径（2 MiB / 3000 / 3000 / 24h / 5min）", () => {
    expect(STATS_UPLOAD_LIMITS).toEqual({
      maxBytes: 2 * 1024 * 1024,
      maxDomains: 3000,
      maxIps: 3000,
      maxPeriodHours: 24,
      bucketMinutes: 5,
    });
  });

  it("政策与同意文本版本为稳定串（端上据此判断展示）", () => {
    expect(STATS_POLICY_VERSION).toBe("pol_2026_11");
    expect(STATS_CONSENT_VERSION).toBe("consent_2026_11");
  });

  it("维度码为封闭集合，未知码一律不合法", () => {
    expect(isKnownDimensionCode("blockReason", "none")).toBe(true);
    expect(isKnownDimensionCode("blockReason", "sandbox")).toBe(false);
    expect(isKnownDimensionCode("qtypeMix", "MX")).toBe(false);
    expect(isKnownDimensionCode("rcodeMix", "REFUSED")).toBe(false);
    for (const section of ["blockReason", "encryptedShare", "qtypeMix", "rcodeMix"] as const) {
      for (const code of DIMENSION_CODES[section]) {
        expect(isKnownDimensionCode(section, code), `${section}.${code}`).toBe(true);
      }
    }
  });

  it("目的国家段只接受 ISO 3166-1 alpha-2 大写形态", () => {
    expect(COUNTRY_CODE_PATTERN.test("CN")).toBe(true);
    expect(COUNTRY_CODE_PATTERN.test("cn")).toBe(false);
    expect(COUNTRY_CODE_PATTERN.test("CHN")).toBe(false);
    expect(isKnownDimensionCode("destinationCountry", "US")).toBe(true);
    expect(isKnownDimensionCode("destinationCountry", "us")).toBe(false);
  });
});
