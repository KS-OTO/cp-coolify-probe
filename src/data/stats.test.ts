/**
 * 聚合统计 DAL 单测（P3-01）。
 *
 * 重点是「同键覆盖写、不累加」与「读不到就是 null」两条语义：
 * 前者决定重传是否会把计数翻倍，后者决定删除链对账是否安全。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { StatsRangeInput } from "./stats";

/** 观察到的数据库动作 */
const state = {
  existing: [] as Array<Record<string, unknown>>,
  removed: [] as Array<Record<string, unknown>>,
  inserted: [] as Array<Record<string, unknown>>,
  updated: [] as Array<Record<string, unknown>>,
  selectCalls: 0,
  deleteCalls: 0,
  resolved: [] as unknown[],
};

/** 链式变量容器（让 where/for/limit 都能被任意顺序调用） */
type Chain = {
  from: () => Chain;
  where: () => Chain;
  orderBy: () => Chain;
  limit: () => Promise<unknown[]>;
  for: () => Promise<unknown[]>;
  then: (resolve: (rows: unknown[]) => unknown) => Promise<unknown>;
};

const db = {
  select: (): Chain => {
    state.selectCalls += 1;
    const chain: Chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => Promise.resolve(state.existing),
      for: () => Promise.resolve(state.existing),
      // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
      then: (resolve) => Promise.resolve(resolve(state.existing)),
    };
    return chain;
  },
  insert: () => ({
    values: async (values: Record<string, unknown>) => {
      state.inserted.push(values);
    },
  }),
  update: () => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        state.updated.push(values);
      },
    }),
  }),
  delete: () => {
    state.deleteCalls += 1;
    return {
      where: () => ({
        returning: async () => state.removed,
      }),
    };
  },
};

mock.module("@/data/client", () => ({
  resolveClient: (client?: unknown) => {
    state.resolved.push(client);
    return db;
  },
}));

const { deleteStatsPeriods, listStatsPeriods, readStatsPeriod, upsertStatsPeriod } = await import("./stats");

/** 合法载荷（与契约校验后的形状一致） */
function payload(overrides: Partial<{ periodStart: Date; totalQueries: number }> = {}) {
  return {
    periodStart: overrides.periodStart ?? new Date("2026-11-20T11:00:00.000Z"),
    periodEnd: new Date("2026-11-20T11:05:00.000Z"),
    bucketMinutes: 5,
    tzOffsetMinutes: 0,
    totalQueries: overrides.totalQueries ?? 10,
    p50Hist: [10, ...Array.from({ length: 23 }, () => 0)],
    topDomains: [{ domain: "example.com", count: 3 }],
    topIps: [{ ip: "203.0.113.9", count: 2 }],
    truncatedDomains: false,
    truncatedIps: false,
    dimensions: { blockReason: { none: 10 }, encryptedShare: { system: 8, encrypted: 2 } },
    protocolShare: { system: 0.8, encrypted: 0.2 },
    k: 3,
  };
}

beforeEach(() => {
  state.existing = [];
  state.removed = [];
  state.inserted = [];
  state.updated = [];
  state.selectCalls = 0;
  state.deleteCalls = 0;
  state.resolved = [];
});

describe("upsertStatsPeriod", () => {
  it("无既有行 → 插入并返回 duplicate=false", async () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    const result = await upsertStatsPeriod({
      deviceId: "dev_01",
      accountId: "acc_01",
      payload: payload(),
      bytes: 512,
      now,
    });
    expect(result).toEqual({ duplicate: false });
    expect(state.inserted).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({
      deviceId: "dev_01",
      accountId: "acc_01",
      totalQueries: 10,
      payloadBytes: 512,
      kAnonymity: 3,
      createdAt: now,
      updatedAt: now,
    });
    expect(state.updated).toHaveLength(0);
  });

  it("同键二次上传 → 覆盖写、不累加，返回 duplicate=true", async () => {
    state.existing = [{ deviceId: "dev_01" }];
    const result = await upsertStatsPeriod({
      deviceId: "dev_01",
      accountId: null,
      payload: payload({ totalQueries: 4 }),
      bytes: 300,
      now: new Date("2026-11-20T12:00:00.000Z"),
    });
    expect(result).toEqual({ duplicate: true });
    expect(state.inserted).toHaveLength(0);
    expect(state.updated).toHaveLength(1);
    expect(state.updated[0]).toMatchObject({ totalQueries: 4, accountId: null, payloadBytes: 300 });
    expect(state.updated[0]).not.toHaveProperty("createdAt");
  });
});

describe("readStatsPeriod", () => {
  it("命中返回周期读模型", async () => {
    state.existing = [
      {
        deviceId: "dev_01",
        periodStart: new Date("2026-11-20T11:00:00.000Z"),
        periodEnd: new Date("2026-11-20T11:05:00.000Z"),
        totalQueries: 10,
      },
    ];
    const record = await readStatsPeriod("dev_01", new Date("2026-11-20T11:00:00.000Z"));
    expect(record).toMatchObject({ deviceId: "dev_01", totalQueries: 10 });
  });

  it("未命中返回 null（删除链对账据此判定已清）", async () => {
    expect(await readStatsPeriod("dev_01", new Date("2026-11-20T11:00:00.000Z"))).toBeNull();
  });
});

const FROM = new Date("2026-11-20T00:00:00.000Z");
const TO = new Date("2026-11-21T00:00:00.000Z");

/** 周期行投影（与 `listStatsPeriods` 的 select 投影一致） */
function statsRow(overrides: Record<string, unknown> = {}) {
  return {
    periodStart: new Date("2026-11-20T11:00:00.000Z"),
    totalQueries: 12,
    p50Hist: [12, ...Array.from({ length: 23 }, () => 0)],
    dimensions: { blockReason: { none: 12 }, encryptedShare: { system: 10, encrypted: 2 } },
    protocolShare: { system: 0.8, encrypted: 0.2 },
    topDomains: [{ domain: "example.com", count: 4 }],
    ...overrides,
  };
}

describe("listStatsPeriods", () => {
  it("设备集合为空 → 直接返回空数组，不触库", async () => {
    const rows = await listStatsPeriods({ deviceIds: [], from: FROM, to: TO });
    expect(rows).toEqual([]);
    expect(state.selectCalls).toBe(0);
  });

  it("正常查询 → 返回行集合，显式客户端被透传到执行体", async () => {
    const row = statsRow();
    state.existing = [row];
    const client = { marker: "tx" } as unknown as NonNullable<StatsRangeInput["client"]>;
    const rows = await listStatsPeriods({ deviceIds: ["dev_01", "dev_02"], from: FROM, to: TO, client });
    expect(rows).toEqual([row]);
    expect(state.selectCalls).toBe(1);
    expect(state.resolved).toEqual([client]);
  });
});

describe("deleteStatsPeriods", () => {
  it("设备集合为空 → 返回 0，不触库", async () => {
    expect(await deleteStatsPeriods({ deviceIds: [], from: FROM, to: TO })).toBe(0);
    expect(state.deleteCalls).toBe(0);
  });

  it("正常删除 → 返回实际删除行数，显式客户端被透传到执行体", async () => {
    state.removed = [
      { periodStart: new Date("2026-11-20T11:00:00.000Z") },
      { periodStart: new Date("2026-11-20T11:05:00.000Z") },
    ];
    const client = { marker: "tx" } as unknown as NonNullable<StatsRangeInput["client"]>;
    expect(await deleteStatsPeriods({ deviceIds: ["dev_01"], from: FROM, to: TO, client })).toBe(2);
    expect(state.deleteCalls).toBe(1);
    expect(state.resolved).toEqual([client]);
  });
});
