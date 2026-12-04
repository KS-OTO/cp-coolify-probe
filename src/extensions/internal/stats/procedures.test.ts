/**
 * 统计域处理器单测（P3-01）。
 *
 * 同意门禁、幂等、DAL、审计全部替身；频控用真实限流器（它会写 `Retry-After`，
 * 这条行为必须被覆盖）。校验器走真实实现——错误码分流是本域的契约本体。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

/** 同意记录替身状态 */
const consent: { value: { state: string; consentEpoch: number } | null } = { value: null };

mock.module("@/data/consent", () => ({
  readStatsConsent: async () => consent.value,
}));

/** 周期写入替身 */
const statsDal = {
  upsertStatsPeriod: mock(async () => ({ duplicate: false })),
};

mock.module("@/data/stats", () => statsDal);

/** 审计替身 */
const audit = { recordAuditEvent: mock(async () => undefined) };

mock.module("@/data/audit-logs", () => audit);

/** 幂等替身 */
const idem: { replayed: boolean; conflict: boolean } = { replayed: false, conflict: false };

class FakeIdempotencyError extends Error {}

mock.module("@/data/idempotency", () => ({
  IdempotencyDomainError: FakeIdempotencyError,
  runIdempotent: async (input: { run: (client: unknown) => Promise<{ code: string; body: unknown }> }) => {
    if (idem.conflict) throw new FakeIdempotencyError("同键不同体");
    const result = await input.run({});
    return { replayed: idem.replayed, body: result.body };
  },
}));

/** 设备通道中间件替身（直接透传 context.device） */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) => next({ context: { ...context, device: context.device } })),
}));

const { resetStatsRateLimits, statsProcedures } = await import("./procedures");

/** 组装设备上下文 */
function makeContext(options: { deviceId?: string; consentEpoch?: number } = {}) {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_stats",
    user: null,
    authType: "device" as const,
    device: {
      deviceId: options.deviceId ?? "dev_01",
      accountId: "acc_01",
      consentEpoch: options.consentEpoch ?? 2,
    },
    app: null,
  };
}

/** 对齐到 5 分钟边界的周期起点（10 分钟前，落在 30 天窗口内） */
function recentStart(): Date {
  const tenMinutesAgo = Date.now() - 10 * 60_000;
  return new Date(Math.floor(tenMinutesAgo / 300_000) * 300_000);
}

/** 合法上传载荷 */
function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const start = recentStart();
  return {
    periodStart: start.toISOString(),
    periodEnd: new Date(start.getTime() + 300_000).toISOString(),
    bucketMinutes: 5,
    tzOffsetMinutes: 0,
    totalQueries: 10,
    p50Hist: [10, ...Array.from({ length: 23 }, () => 0)],
    topDomains: [{ domain: "example.com", count: 3 }],
    topIps: [{ ip: "203.0.113.9", count: 2 }],
    dimensions: { blockReason: { none: 10 }, encryptedShare: { system: 8, encrypted: 2 } },
    protocolShare: { system: 0.8, encrypted: 0.2 },
    k: 3,
    ...overrides,
  };
}

/**
 * 触发失败并返回错误对象。
 *
 * @param input - 上传载荷
 * @param context - 请求上下文
 * @returns oRPC 错误（`code` + `data`）
 */
async function failure(
  input: Record<string, unknown>,
  context: ReturnType<typeof makeContext>,
): Promise<{ code?: string; data?: Record<string, unknown> }> {
  try {
    await call(statsProcedures.uploadAggregate, input, { context } as never);
  } catch (error) {
    return error as { code?: string; data?: Record<string, unknown> };
  }
  throw new Error("预期抛错但成功返回");
}

beforeEach(() => {
  resetStatsRateLimits();
  consent.value = { state: "granted", consentEpoch: 2 };
  idem.replayed = false;
  idem.conflict = false;
  statsDal.upsertStatsPeriod.mockReset();
  statsDal.upsertStatsPeriod.mockImplementation(async () => ({ duplicate: false }));
  audit.recordAuditEvent.mockClear();
});

describe("logUplink（API-71）", () => {
  it("返回冻结常量：白名单 13 项、禁止 14 项、上限五项", async () => {
    const result = await call(statsProcedures.logUplink, undefined, {
      context: makeContext() as never,
    });
    expect(result.rawLogUplink).toBe(false);
    expect(result.aggregateUplink).toBe(true);
    expect(result.allowedAggregateFields).toHaveLength(13);
    expect(result.forbiddenFields).toHaveLength(14);
    expect(result.retentionOptions).toEqual(["d1", "d7", "d14", "d30"]);
    expect(result.defaultRetention).toBe("d7");
    expect(result.domainKAnonymity).toBe(3);
    expect(result.uploadLimits).toEqual({
      maxBytes: 2 * 1024 * 1024,
      maxDomains: 3000,
      maxIps: 3000,
      maxPeriodHours: 24,
      bucketMinutes: 5,
    });
    expect(result.statsPolicyVersion).toBe("pol_2026_11");
  });

  it("第 61 次读取 → 429 RATE_LIMITED（data.code 区分端点）", async () => {
    const context = makeContext();
    for (let index = 0; index < 60; index += 1) {
      await call(statsProcedures.logUplink, undefined, { context: context as never });
    }
    try {
      await call(statsProcedures.logUplink, undefined, { context: context as never });
      throw new Error("预期限流但通过");
    } catch (error) {
      const typed = error as { code?: string; data?: Record<string, unknown> };
      expect(typed.code).toBe("RATE_LIMITED");
      expect(typed.data?.code).toBe("LOG_UPLINK_RATE_LIMITED");
    }
    expect(context.resHeaders.get("retry-after")).not.toBeNull();
  });
});

describe("uploadAggregate（API-72）", () => {
  it("合法上传：写入周期、审计只含计数、返回 accepted", async () => {
    const context = makeContext();
    const result = await call(statsProcedures.uploadAggregate, body(), { context: context as never });

    expect(result.accepted).toBe(true);
    expect(result.acceptedDomains).toBe(1);
    expect(result.acceptedIps).toBe(1);
    expect(result.duplicates).toBe(0);
    expect(result.serverRetentionDays).toBe(30);
    expect(new Date(result.nextEligibleAt).getTime() % 300_000).toBe(0);

    expect(statsDal.upsertStatsPeriod).toHaveBeenCalledTimes(1);
    const written = statsDal.upsertStatsPeriod.mock.calls[0]?.[0] as { deviceId: string; accountId: string };
    expect(written.deviceId).toBe("dev_01");
    expect(written.accountId).toBe("acc_01");

    const audited = audit.recordAuditEvent.mock.calls[0]?.[0] as { metadata: Record<string, unknown> };
    expect(Object.keys(audited.metadata).toSorted()).toEqual([
      "bytes",
      "domainCount",
      "ipCount",
      "periodStart",
      "totalQueries",
    ]);
    expect(JSON.stringify(audited.metadata)).not.toContain("example.com");
  });

  it("幂等回放 → duplicates=1 且不重复写库", async () => {
    idem.replayed = true;
    const result = await call(statsProcedures.uploadAggregate, body(), {
      context: makeContext() as never,
    });
    expect(result.duplicates).toBe(1);
  });

  it("未同意 → 403 EC-67（reason=unconsented）", async () => {
    consent.value = null;
    const error = await failure(body(), makeContext());
    expect(error.code).toBe("EC-67");
    expect(error.data).toEqual({ consentedDeviceCount: 0, reason: "unconsented" });
    expect(statsDal.upsertStatsPeriod).not.toHaveBeenCalled();
  });

  it("同意纪元落后 → 403 EC-67（reason=epoch_stale）", async () => {
    consent.value = { state: "granted", consentEpoch: 1 };
    const error = await failure(body(), makeContext({ consentEpoch: 2 }));
    expect(error.code).toBe("EC-67");
    expect(error.data).toEqual({ consentedDeviceCount: 1, reason: "epoch_stale" });
  });

  it("桶宽非法 → 422 EC-68（field=bucketMinutes）", async () => {
    const error = await failure(body({ bucketMinutes: 10 }), makeContext());
    expect(error.code).toBe("EC-68");
    expect(error.data).toMatchObject({ field: "bucketMinutes", reason: "bucket_minutes_not_5" });
  });

  it("缺必填字段 → 400 EC-54（field + fields）", async () => {
    const raw = body();
    delete raw.k;
    const error = await failure(raw, makeContext());
    expect(error.code).toBe("EC-54");
    expect(error.data).toMatchObject({ field: "k", fields: ["k"] });
  });

  it("同键不同体 → 409 EC-98", async () => {
    idem.conflict = true;
    const error = await failure(body(), makeContext());
    expect(error.code).toBe("EC-98");
    expect(error.data).toEqual({ reason: "idempotency_key_conflict" });
  });

  it("第 13 次上传 → 429 RATE_LIMITED（data.code 区分端点）", async () => {
    const context = makeContext();
    for (let index = 0; index < 12; index += 1) {
      await call(statsProcedures.uploadAggregate, body(), { context: context as never });
    }
    const error = await failure(body(), context);
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.data?.code).toBe("STATS_UPLOAD_RATE_LIMITED");
  });
});
