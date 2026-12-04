/**
 * 统计查询/删桶契约单测（P3-02）：路由表、双通道 security、输入校验、输出形状。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";
import { STATS_QUERY_SCOPES, SUPPRESSED_REASONS, statsQueryContract } from "./query-contracts";

/** oRPC beta 把 schema 收在 `~orpc` 里，这里取首个输入/输出 schema */
type SchemaLedger = {
  "~orpc": { inputSchemas: unknown[]; outputSchemas: unknown[] };
};

/** 结构化 schema 视图（只需 `safeParse`） */
type Parseable = { safeParse: (value: unknown) => { success: boolean } };

/** 取输入 schema */
function inputSchemaOf(contract: unknown): Parseable {
  return (contract as SchemaLedger)["~orpc"].inputSchemas[0] as Parseable;
}

/** 取输出 schema */
function outputSchemaOf(contract: unknown): Parseable {
  return (contract as SchemaLedger)["~orpc"].outputSchemas[0] as Parseable;
}

describe("statsQueryContract", () => {
  it("恰好两端点（查询 · 删桶）", () => {
    expect(Object.keys(statsQueryContract).toSorted()).toEqual(["purgeAggregate", "queryAggregate"]);
    expect(STATS_QUERY_SCOPES).toEqual(["device", "policy", "account"]);
    expect(SUPPRESSED_REASONS).toEqual(["policyScope", "kAnonymity", "not_instrumented"]);
  });

  it("method/path/successStatus 与 APP API-73/API-74 一致", () => {
    const query = getOpenAPIMeta(statsQueryContract.queryAggregate);
    expect(query?.method).toBe("GET");
    expect(query?.path).toBe("/api/v1/stats/aggregate");
    expect(query?.successStatus).toBe(200);
    expect(query?.tags).toEqual(["stats"]);

    const purge = getOpenAPIMeta(statsQueryContract.purgeAggregate);
    expect(purge?.method).toBe("DELETE");
    expect(purge?.path).toBe("/api/v1/stats/aggregate");
    expect(purge?.successStatus).toBe(200);
    expect(purge?.tags).toEqual(["stats"]);
  });

  it("两端点都声明双通道 security（设备令牌 + 账号 JWT）", () => {
    for (const contract of Object.values(statsQueryContract)) {
      const meta = getOpenAPIMeta(contract);
      const spec = meta?.spec as ((current: object) => { security: unknown }) | undefined;
      expect(spec?.({})?.security).toEqual([{ [SECURITY_DEVICE_TOKEN]: [] }, { [SECURITY_APP_JWT]: [] }]);
    }
  });

  it("description/summary 满足文档门禁", () => {
    for (const [name, contract] of Object.entries(statsQueryContract)) {
      const meta = getOpenAPIMeta(contract);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
    }
  });

  it("查询输入校验：limit 1~50 且字符串可转数字", () => {
    const input = inputSchemaOf(statsQueryContract.queryAggregate);
    const base = {
      scope: "device",
      periodStart: "2026-11-20T00:00:00.000Z",
      periodEnd: "2026-11-20T01:00:00.000Z",
    };
    expect(input.safeParse({ ...base, limit: "10", dimension: "d01" }).success).toBe(true);
    expect(input.safeParse({ ...base, limit: 0 }).success).toBe(false);
    expect(input.safeParse({ ...base, limit: 51 }).success).toBe(false);
    expect(input.safeParse({ ...base, dimension: "d1" }).success).toBe(false);
    expect(input.safeParse({ ...base, scope: "nope" }).success).toBe(false);
  });

  it("删桶输入校验：day 必须 YYYY-MM-DD，时区 -720~840", () => {
    const input = inputSchemaOf(statsQueryContract.purgeAggregate);
    expect(input.safeParse({ scope: "account", day: "2026-11-20" }).success).toBe(true);
    expect(input.safeParse({ scope: "account", day: "2026/11/20" }).success).toBe(false);
    expect(input.safeParse({ scope: "account", tzOffsetMinutes: "480" }).success).toBe(true);
    expect(input.safeParse({ scope: "account", tzOffsetMinutes: 900 }).success).toBe(false);
    expect(input.safeParse({ scope: "policy" }).success).toBe(false);
  });

  it("dnssecQueries 只能为 null（契约恒空）", () => {
    const output = outputSchemaOf(statsQueryContract.queryAggregate);
    const base = {
      scope: "device",
      dimension: "d01",
      periodStart: "2026-11-20T00:00:00.000Z",
      periodEnd: "2026-11-20T01:00:00.000Z",
      summary: {
        totalQueries: 1,
        resolvedDomains: 1,
        blockedDomains: null,
        blockedQueries: 0,
        p50: null,
        p95: null,
        p50Hist: [1],
        histBucketWidth: "1h",
        encryptedShare: 0,
        gafamQueries: null,
        dnssecQueries: null,
      },
      items: [],
      suppressedReason: null,
      sampleInsufficient: false,
      consentedDeviceCount: 1,
      deviceCount: 1,
      histBasis: "utc_hour",
      domainKAnonymity: 3,
      classificationVersion: null,
      purgeEta: null,
    };
    expect(output.safeParse(base).success).toBe(true);
    expect(output.safeParse({ ...base, summary: { ...base.summary, dnssecQueries: 0 } }).success).toBe(false);
  });
});
