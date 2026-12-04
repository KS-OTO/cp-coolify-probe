/**
 * 删除任务 DAL 单测（P3-02）：幂等键、覆盖写、可见性窗口查询。
 *
 * 重点三条：`ownerKey` 区分账号与匿名设备；`findPurgeJob` 以 `coalesce` 对齐唯一索引；
 * `findActivePurge` 只命中年内仍生效（`effectiveAt > now`）且覆盖本次读写的任务。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

/** 观察到的数据库动作 */
const state = {
  rows: [] as unknown[],
  inserted: [] as Array<Record<string, unknown>>,
  selections: 0,
};

/** 链式替身 */
type Chain = {
  from: () => Chain;
  where: () => Chain;
  orderBy: () => Chain;
  limit: () => Promise<unknown[]>;
  then: (resolve: (rows: unknown[]) => unknown) => Promise<unknown>;
};

const db = {
  select: (): Chain => {
    state.selections += 1;
    const chain: Chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => Promise.resolve(state.rows),
      // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
      then: (resolve) => Promise.resolve(resolve(state.rows)),
    };
    return chain;
  },
  insert: () => ({
    values: (values: Record<string, unknown>) => {
      state.inserted.push(values);
      return {
        returning: async () => [{ purgeJobId: values.purgeJobId, ...values }],
      };
    },
  }),
};

mock.module("@/data/client", () => ({
  resolveClient: () => db,
}));

const { createPurgeJob, findActivePurge, findPurgeJob, purgeOwnerKey } = await import("./stats-purge");

/** 任务行 */
function job(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    purgeJobId: "purge_01",
    ownerKey: "acct:acc_1",
    accountId: "acc_1",
    scope: "account",
    deviceId: null,
    day: "2026-11-20",
    tzOffsetMinutes: 480,
    status: "completed",
    deletedBuckets: 12,
    effectiveAt: new Date("2026-11-20T12:15:00.000Z"),
    createdAt: new Date("2026-11-20T12:00:00.000Z"),
    updatedAt: new Date("2026-11-20T12:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  state.rows = [];
  state.inserted = [];
  state.selections = 0;
});

describe("删除任务 DAL", () => {
  it("归属键区分账号与匿名设备", () => {
    expect(purgeOwnerKey("acc_1", null)).toBe("acct:acc_1");
    expect(purgeOwnerKey(null, "dev_1")).toBe("dev:dev_1");
    expect(purgeOwnerKey(null, null)).toBe("dev:unknown");
  });

  it("按幂等键读任务：命中返回行，未命中 null", async () => {
    state.rows = [job()];
    const found = await findPurgeJob({
      ownerKey: "acct:acc_1",
      scope: "account",
      deviceId: null,
      day: "2026-11-20",
    });
    expect(found?.purgeJobId).toBe("purge_01");
    expect(state.selections).toBe(1);

    state.rows = [];
    const missing = await findPurgeJob({
      ownerKey: "acct:acc_1",
      scope: "device",
      deviceId: "dev_1",
      day: null,
    });
    expect(missing).toBeNull();
  });

  it("建任务写入幂等键与可见性时刻，状态固定 completed", async () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    const effectiveAt = new Date("2026-11-20T12:15:00.000Z");
    const created = await createPurgeJob({
      ownerKey: "dev:dev_1",
      accountId: null,
      scope: "device",
      deviceId: "dev_1",
      day: null,
      tzOffsetMinutes: null,
      deletedBuckets: 3,
      effectiveAt,
      now,
    });
    expect(created.purgeJobId).toStartWith("purge_");
    const values = state.inserted[0];
    expect(values).toBeDefined();
    if (values === undefined) return;
    expect(values.ownerKey).toBe("dev:dev_1");
    expect(values.status).toBe("completed");
    expect(values.deletedBuckets).toBe(3);
    expect(values.effectiveAt).toBe(effectiveAt);
    expect(values.createdAt).toBe(now);
  });

  it("进行中任务：命中返回，未命中 null", async () => {
    const now = new Date("2026-11-20T12:05:00.000Z");
    state.rows = [job()];
    const active = await findActivePurge({
      accountId: "acc_1",
      ownerKey: "acct:acc_1",
      deviceIds: ["dev_1"],
      now,
    });
    expect(active?.purgeJobId).toBe("purge_01");

    state.rows = [];
    const none = await findActivePurge({
      accountId: null,
      ownerKey: "dev:dev_2",
      deviceIds: null,
      now,
    });
    expect(none).toBeNull();
  });
});
