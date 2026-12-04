/**
 * 删除桶处理器单测（P3-02：API-74）。
 *
 * 覆盖四条最易错语义：24 h 幂等回放、过期日不删但回 `alreadyPurged`,
 * 未来日 422、以及「账号级删除仅主控」的越权分支。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

/** 数据面替身状态 */
const state = {
  devices: new Map<string, Record<string, unknown>>(),
  accountDeviceIds: [] as string[],
  deleted: [] as unknown[],
  deletedRows: 0,
  jobs: [] as Record<string, unknown>[],
  created: [] as Record<string, unknown>[],
  audited: [] as Record<string, unknown>[],
  insertError: null as unknown,
  insertAttempted: false,
  raced: null as Record<string, unknown> | null,
};

mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: async (input: Record<string, unknown>) => {
    state.audited.push(input);
  },
}));

mock.module("@/data/devices", () => ({
  readDevice: async (deviceId: string) => state.devices.get(deviceId) ?? null,
  listAccountDeviceIds: async () => state.accountDeviceIds,
  countAccountDevices: async () => state.accountDeviceIds.length,
}));

mock.module("@/data/stats", () => ({
  deleteStatsPeriods: async (input: unknown) => {
    state.deleted.push(input);
    return state.deletedRows;
  },
  listStatsPeriods: async () => [],
}));

mock.module("@/data/stats-purge", () => ({
  purgeOwnerKey: (accountId: string | null, deviceId: string | null) =>
    accountId === null ? `dev:${deviceId ?? "unknown"}` : `acct:${accountId}`,
  findPurgeJob: async (input: { ownerKey: string; scope: string; deviceId: string | null; day: string | null }) => {
    const matches = (job: Record<string, unknown>): boolean =>
      job.ownerKey === input.ownerKey &&
      job.scope === input.scope &&
      (job.deviceId ?? null) === input.deviceId &&
      (job.day ?? null) === input.day;
    const existing = state.jobs.find(matches);
    if (existing !== undefined) return existing;
    // 竞态替身：插入失败后才可见，模拟并发写入者抢先落库的任务
    if (state.insertAttempted && state.raced !== null && matches(state.raced)) return state.raced;
    return null;
  },
  createPurgeJob: async (input: Record<string, unknown>) => {
    if (state.insertError !== null) {
      state.insertAttempted = true;
      throw state.insertError;
    }
    const job = {
      purgeJobId: `purge_${state.created.length + 1}`,
      ...input,
      createdAt: input.now,
      updatedAt: input.now,
      status: "completed",
    };
    state.created.push(job);
    state.jobs.push(job);
    return job;
  },
}));

mock.module("@/data/consent", () => ({
  readStatsConsent: async () => ({ state: "granted", consentEpoch: 1 }),
  listConsentedDeviceIds: async () => [],
}));

mock.module("@/data/policies", () => ({
  readPolicy: async () => null,
}));

/** 双通道中间件替身 */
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

const { resetPurgeRateLimits, statsPurgeProcedures } = await import("./purge-procedures");
const { purgeAggregate } = statsPurgeProcedures;

/** 当前客户端日 */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** 设备上下文 */
function deviceContext(deviceId = "dev_1", accountId: string | null = "acc_1") {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_p",
    user: null,
    authType: "device" as const,
    device: { deviceId, accountId, consentEpoch: 1 },
    app: null,
  };
}

/** 账号上下文 */
function appContext(deviceId: string | null = null) {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.2",
    requestId: "req_p2",
    user: null,
    authType: "jwt" as const,
    device: null,
    app: { userId: "usr_1", deviceId },
  };
}

/** 取错误对象 */
async function failure(
  input: Record<string, unknown>,
  context: ReturnType<typeof appContext> | ReturnType<typeof deviceContext>,
): Promise<{ code: string; data?: unknown }> {
  try {
    await call(purgeAggregate, input as never, { context } as never);
  } catch (error) {
    return error as { code: string; data?: unknown };
  }
  throw new Error("预期抛错但成功返回");
}

beforeEach(() => {
  resetPurgeRateLimits();
  state.devices = new Map([
    [
      "dev_1",
      {
        deviceId: "dev_1",
        accountId: "acc_1",
        name: "本机",
        platform: "android",
        role: "master",
        status: "active",
        publicKeySpki: null,
        createdAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    ],
    [
      "dev_member",
      {
        deviceId: "dev_member",
        accountId: "acc_1",
        name: "子设备",
        platform: "android",
        role: "member",
        status: "active",
        publicKeySpki: null,
        createdAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    ],
  ]);
  state.accountDeviceIds = ["dev_1", "dev_member"];
  state.deleted = [];
  state.deletedRows = 0;
  state.jobs = [];
  state.created = [];
  state.audited = [];
  state.insertError = null;
  state.insertAttempted = false;
  state.raced = null;
});

describe("删除桶处理器", () => {
  it("设备视角：删当天并留下 15 分钟可见性窗口", async () => {
    state.deletedRows = 7;
    const result = await call(purgeAggregate, { scope: "device", day: today(), tzOffsetMinutes: 480 } as never, {
      context: deviceContext() as never,
    });
    expect(result.deletedBuckets).toBe(7);
    expect(result.alreadyPurged).toBe(false);
    expect(result.purgeJobId).toStartWith("purge_");
    expect(new Date(result.effectiveAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(state.deleted).toHaveLength(1);
    expect(state.audited[0]).toMatchObject({
      action: "stats.aggregate-purge",
      actorRole: "app-account",
      metadata: { scope: "device", deletedBuckets: 7, day: today() },
    });
  });

  it("24 h 内重复调用 → 同一任务，alreadyPurged=true，不再删除", async () => {
    state.deletedRows = 2;
    const first = await call(purgeAggregate, { scope: "device", day: today() } as never, {
      context: deviceContext() as never,
    });
    const second = await call(purgeAggregate, { scope: "device", day: today() } as never, {
      context: deviceContext() as never,
    });
    expect(second.purgeJobId).toBe(first.purgeJobId);
    expect(second.effectiveAt).toBe(first.effectiveAt);
    expect(second.alreadyPurged).toBe(true);
    expect(state.deleted).toHaveLength(1);
    expect(state.audited).toHaveLength(1);
  });

  it("早于保留窗口的日：200 且 alreadyPurged=true，不删任何行", async () => {
    const oldDay = new Date(Date.now() - 60 * 24 * 3600_000).toISOString().slice(0, 10);
    const result = await call(purgeAggregate, { scope: "device", day: oldDay } as never, {
      context: deviceContext() as never,
    });
    expect(result.deletedBuckets).toBe(0);
    expect(result.alreadyPurged).toBe(true);
    expect(state.deleted).toHaveLength(0);
  });

  it("未来日 → 422 EC-55（field=day）", async () => {
    const error = await failure({ scope: "device", day: "2099-01-01" }, deviceContext());
    expect(error.code).toBe("EC-55");
    expect(error.data).toEqual({ field: "day", reason: "future_day" });
  });

  it("时区非 15 倍数 → 422 EC-55；越界由输入 schema 先行拦截", async () => {
    const notMultiple = await failure({ scope: "device", day: today(), tzOffsetMinutes: 10 }, deviceContext());
    expect(notMultiple.code).toBe("EC-55");
    expect(notMultiple.data).toEqual({ field: "tzOffsetMinutes", reason: "not_multiple_of_15" });
    const outOfRange = await failure({ scope: "device", day: today(), tzOffsetMinutes: 900 }, deviceContext());
    expect(outOfRange.code).toBe("BAD_REQUEST");
  });

  it("账号级删除：设备令牌一律 403 EC-29（主控也不行）", async () => {
    const error = await failure({ scope: "account", day: today() }, deviceContext());
    expect(error.code).toBe("EC-29");
  });

  it("账号级删除：绑定 member 的账号通道 → 403；无绑定 → 放行", async () => {
    const member = await failure({ scope: "account", day: today() }, appContext("dev_member"));
    expect(member.code).toBe("EC-29");

    state.deletedRows = 3;
    const result = await call(purgeAggregate, { scope: "account", day: today() } as never, {
      context: appContext() as never,
    });
    expect(result.deletedBuckets).toBe(3);
    expect(state.deleted[0]).toMatchObject({ deviceIds: ["dev_1", "dev_member"] });
  });

  it("设备级删除他机必须属本账号（跨账号 → 403 EC-29）", async () => {
    state.devices.set("dev_x", {
      deviceId: "dev_x",
      accountId: "acc_2",
      name: "别人的",
      platform: "android",
      role: "member",
      status: "active",
      publicKeySpki: null,
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    const error = await failure({ scope: "device", deviceId: "dev_x", day: today() }, appContext());
    expect(error.code).toBe("EC-29");
  });

  it("第 4 次删除 → 429 且写 Retry-After", async () => {
    const context = deviceContext();
    for (let index = 0; index < 3; index += 1) {
      await call(purgeAggregate, { scope: "device", day: today() } as never, {
        context: context as never,
      });
    }
    const error = await failure({ scope: "device", day: today() }, context);
    expect(error.code).toBe("RATE_LIMITED");
    expect((error.data as { code: string }).code).toBe("STATS_PURGE_RATE_LIMITED");
    expect(context.resHeaders.get("retry-after")).not.toBeNull();
  });

  it("并发唯一冲突：回读既有任务并标 alreadyPurged", async () => {
    state.raced = {
      purgeJobId: "purge_raced",
      ownerKey: "acct:acc_1",
      accountId: "acc_1",
      scope: "device",
      deviceId: "dev_1",
      day: today(),
      deletedBuckets: 5,
      effectiveAt: new Date("2026-11-20T00:15:00.000Z"),
      createdAt: new Date(Date.now() - 60_000),
      status: "completed",
    };
    state.insertError = Object.assign(new Error("duplicate key"), { code: "23505" });
    const result = await call(purgeAggregate, { scope: "device", day: today() } as never, {
      context: deviceContext() as never,
    });
    expect(result.purgeJobId).toBe("purge_raced");
    expect(result.alreadyPurged).toBe(true);
    expect(result.deletedBuckets).toBe(5);
  });

  it("未指定 day 时按保留窗口整段删除", async () => {
    state.deletedRows = 4;
    const result = await call(purgeAggregate, { scope: "device" } as never, {
      context: deviceContext() as never,
    });
    expect(result.deletedBuckets).toBe(4);
    expect(result.alreadyPurged).toBe(false);
    const ranges = state.deleted as { from: Date; to: Date }[];
    expect(ranges[0]!.from.getTime()).toBeLessThan(ranges[0]!.to.getTime());
  });

  it("非唯一冲突的错误原样抛出", async () => {
    state.insertError = new Error("connection reset");
    const error = await failure({ scope: "device", day: today() }, deviceContext());
    expect((error as unknown as Error).message).toBe("connection reset");
  });
});
