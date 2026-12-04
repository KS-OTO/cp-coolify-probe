/**
 * 统计查询处理器单测（P3-02：API-73）。
 *
 * 视角裁决走真实 `query-auth`（它的越权语义就是契约本体），数据面全替身：
 * 分页行、设备计数、删除门禁。「抑制明细」与「k 匿名」两条最容易写错的路径各有专例。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

/** 数据面替身状态 */
const state = {
  consent: { state: "granted", consentEpoch: 1 } as { state: string } | null,
  devices: new Map<string, Record<string, unknown>>(),
  consented: [] as string[],
  policies: new Map<string, { policyId: string; accountId: string }>(),
  rows: [] as unknown[],
  deviceCount: 1,
  active: null as { effectiveAt: Date } | null,
  listedWith: null as unknown,
};

mock.module("@/data/consent", () => ({
  readStatsConsent: async () => state.consent,
  listConsentedDeviceIds: async () => state.consented,
}));

mock.module("@/data/devices", () => ({
  readDevice: async (deviceId: string) => state.devices.get(deviceId) ?? null,
  countAccountDevices: async () => state.deviceCount,
}));

mock.module("@/data/policies", () => ({
  readPolicy: async (policyId: string) => state.policies.get(policyId) ?? null,
}));

mock.module("@/data/stats-purge", () => ({
  findActivePurge: async () => state.active,
  purgeOwnerKey: (accountId: string | null, deviceId: string | null) =>
    accountId === null ? `dev:${deviceId ?? "unknown"}` : `acct:${accountId}`,
}));

mock.module("@/data/stats", () => ({
  listStatsPeriods: async (input: unknown) => {
    state.listedWith = input;
    return state.rows;
  },
}));

/** 双通道中间件替身（直接透传 context 上的 app/device） */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) => next({ context: { ...context, device: context.device } })),
  deviceOrAccountAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) =>
      next({ context: { ...context, app: context.app, device: context.device } }),
    ),
}));

const { queryAggregate } = await import("./query-procedures").then((module) => ({
  queryAggregate: module.statsQueryProcedures.queryAggregate,
}));
const { resetQueryRateLimits } = await import("./query-procedures");

/** 当前 5 分钟槽的起点（保证落在保留窗口内且对齐） */
function alignedNow(): number {
  return Math.floor(Date.now() / 300_000) * 300_000;
}

/** 统计周期行 */
function row(startOffsetMinutes: number, overrides: Record<string, unknown> = {}): unknown {
  const start = new Date(alignedNow() - 60 * 60_000 + startOffsetMinutes * 60_000);
  return {
    periodStart: start,
    periodEnd: new Date(start.getTime() + 300_000),
    totalQueries: 10,
    p50Hist: [10, ...Array.from({ length: 23 }, () => 0)],
    dimensions: { blockReason: { none: 10 }, encryptedShare: { system: 8, encrypted: 2 } },
    protocolShare: { system: 0.8, encrypted: 0.2 },
    topDomains: [
      { domain: "b.example.com", count: 4 },
      { domain: "a.example.com", count: 6 },
    ],
    ...overrides,
  };
}

/** 设备上下文 */
function deviceContext(deviceId = "dev_1") {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_q",
    user: null,
    authType: "device" as const,
    device: { deviceId, accountId: "usr_1", consentEpoch: 1 },
    app: null,
  };
}

/** 账号上下文 */
function appContext() {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.2",
    requestId: "req_q2",
    user: null,
    authType: "jwt" as const,
    device: null,
    app: { userId: "usr_1", deviceId: null },
  };
}

/** 合法查询入参 */
function query(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    scope: "device",
    periodStart: new Date(alignedNow() - 3 * 3600_000).toISOString(),
    periodEnd: new Date(alignedNow()).toISOString(),
    ...overrides,
  };
}

/** 取错误对象 */
async function failure(
  input: Record<string, unknown>,
  context: ReturnType<typeof appContext> | ReturnType<typeof deviceContext>,
): Promise<{ code: string; data?: unknown }> {
  try {
    await call(queryAggregate, input as never, { context } as never);
  } catch (error) {
    return error as { code: string; data?: unknown };
  }
  throw new Error("预期抛错但成功返回");
}

beforeEach(() => {
  resetQueryRateLimits();
  state.consent = { state: "granted", consentEpoch: 1 };
  state.devices = new Map([
    [
      "dev_1",
      {
        deviceId: "dev_1",
        accountId: "usr_1",
        name: "本机",
        platform: "android",
        role: "master",
        status: "active",
        publicKeySpki: null,
        createdAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    ],
  ]);
  state.consented = ["dev_1", "dev_2", "dev_3"];
  state.policies = new Map([["pol_1", { policyId: "pol_1", accountId: "usr_1" }]]);
  state.rows = [];
  state.deviceCount = 1;
  state.active = null;
  state.listedWith = null;
});

describe("统计查询处理器", () => {
  it("设备视角：汇总、域名明细降序、抑制项为 null", async () => {
    state.rows = [row(0), row(5)];
    const result = await call(queryAggregate, query() as never, {
      context: deviceContext() as never,
    });
    expect(result.scope).toBe("device");
    expect(result.dimension).toBe("d01");
    expect(result.summary.totalQueries).toBe(20);
    expect(result.summary.dnssecQueries).toBeNull();
    expect(result.summary.encryptedShare).toBe(0.2);
    expect(result.items.map((item) => item.key)).toEqual(["a.example.com", "b.example.com"]);
    expect(result.items[0]?.count).toBe(12);
    expect(result.suppressedReason).toBeNull();
    expect(result.consentedDeviceCount).toBe(1);
    expect(result.deviceCount).toBe(1);
    expect(result.histBasis).toBe("utc_hour");
    expect(result.purgeEta).toBeNull();
    expect(state.listedWith).toMatchObject({ deviceIds: ["dev_1"] });
  });

  it("区间必须整 5 分钟对齐", async () => {
    const error = await failure(
      query({ periodStart: new Date(alignedNow() - 3 * 3600_000 + 60_000).toISOString() }),
      deviceContext(),
    );
    expect(error.code).toBe("EC-77");
    expect(error.data).toEqual({ field: "periodStart", reason: "not_aligned_5min" });
  });

  it("跨度超过 30 天 → EC-77", async () => {
    const end = alignedNow();
    const error = await failure(
      query({
        periodStart: new Date(end - 31 * 24 * 3600_000).toISOString(),
        periodEnd: new Date(end).toISOString(),
      }),
      deviceContext(),
    );
    expect(error.code).toBe("EC-77");
    expect((error.data as { reason: string }).reason).toBe("span_over_30d");
  });

  it("未知维度 → 422 EC-55", async () => {
    const error = await failure(query({ dimension: "d99" }), deviceContext());
    expect(error.code).toBe("EC-55");
    expect(error.data).toEqual({ field: "dimension", reason: "unknown_dimension" });
  });

  it("账号级域名维度：已同意设备不足 3 台 → 403 EC-67（只带计数）", async () => {
    state.consented = ["dev_1", "dev_2"];
    const error = await failure(query({ scope: "account" }), appContext());
    expect(error.code).toBe("EC-67");
    expect(error.data).toEqual({
      consentedDeviceCount: 2,
      domainKAnonymity: 3,
      reason: "k_below_threshold",
    });
  });

  it("防护方案级域名维度：200 但明细为空、抑制原因 policyScope", async () => {
    state.rows = [row(0)];
    const result = await call(queryAggregate, query({ scope: "policy", policyId: "pol_1" }) as never, {
      context: appContext() as never,
    });
    expect(result.items).toEqual([]);
    expect(result.suppressedReason).toBe("policyScope");
    expect(result.summary.totalQueries).toBe(10);
    expect(result.scope).toBe("policy");
  });

  it("未采集维度（d06）：明细为空、抑制原因 not_instrumented", async () => {
    state.rows = [row(0)];
    const result = await call(queryAggregate, query({ dimension: "d06" }) as never, {
      context: deviceContext() as never,
    });
    expect(result.items).toEqual([]);
    expect(result.suppressedReason).toBe("not_instrumented");
  });

  it("删除进行中 → 409 EC-78 + purgeEta", async () => {
    state.active = { effectiveAt: new Date(alignedNow() + 600_000) };
    const error = await failure(query(), deviceContext());
    expect(error.code).toBe("EC-78");
    expect((error.data as { purgeEta: string }).purgeEta).toBe(new Date(alignedNow() + 600_000).toISOString());
  });

  it("账号视角 deviceCount 取账号内设备数（≥ 已同意数）", async () => {
    state.deviceCount = 5;
    const result = await call(queryAggregate, query({ scope: "account", dimension: "d04" }) as never, {
      context: appContext() as never,
    });
    expect(result.deviceCount).toBe(5);
    expect(result.consentedDeviceCount).toBe(3);
  });

  it("第 31 次查询 → 429 且写 Retry-After", async () => {
    const context = deviceContext();
    for (let index = 0; index < 30; index += 1) {
      await call(queryAggregate, query() as never, { context: context as never });
    }
    const error = await failure(query(), context);
    expect(error.code).toBe("RATE_LIMITED");
    expect((error.data as { code: string }).code).toBe("STATS_QUERY_RATE_LIMITED");
    expect(context.resHeaders.get("retry-after")).not.toBeNull();
  });
});
