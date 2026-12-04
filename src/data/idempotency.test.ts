/**
 * 幂等键 DAL 单测（C-12）。
 *
 * 用单行内存事务替身覆盖四类可观察行为：首次执行、同体重放、异体冲突、过期重置。
 * SQL 形状（唯一索引、行锁）不做断言——那是 drizzle/Postgres 的职责。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

/** 内存行（字段与 `idempotency_keys` 对齐） */
interface Row {
  id: string;
  scope: string;
  endpoint: string;
  key: string;
  requestHash: string;
  responseCode: string | null;
  responseBody: unknown;
  createdAt: Date;
  expiresAt: Date;
}

const state: { rows: Row[] } = { rows: [] };

/** 单行事务替身：`select … for update` 恒取首行，`update` 也作用于首行 */
const fakeClient = {
  execute: async () => [],
  insert: () => ({
    values: (value: Row) => ({
      returning: async () => {
        state.rows.push({ ...value, responseCode: null, responseBody: null });
        return [{ id: value.id }];
      },
    }),
  }),
  select: () => ({
    from: () => ({
      where: () => ({
        for: async () => (state.rows.length === 0 ? [] : [{ ...state.rows[0] }]),
      }),
    }),
  }),
  update: () => ({
    set: (patch: Partial<Row>) => ({
      where: async () => {
        const row = state.rows[0];
        if (row !== undefined) Object.assign(row, patch);
      },
    }),
  }),
};

mock.module("@/db", () => ({
  db: { transaction: async (fn: (client: typeof fakeClient) => Promise<unknown>) => fn(fakeClient) },
}));

const { IdempotencyDomainError, runIdempotent } = await import("./idempotency");

const KEY = "0192f0c0-0000-7000-8000-000000000001";
const BASE = { scope: "acct:acc_1", endpoint: "DELETE /api/v1/devices/{deviceId}", key: KEY };

/**
 * 递增计数器替身（验证 `run` 只执行一次）。
 *
 * @returns 执行体与计数器
 */
function countingRun(): { run: () => Promise<{ code: string; body: { n: number } }>; calls: () => number } {
  let n = 0;
  return {
    run: async () => {
      n += 1;
      return { code: "OK", body: { n } };
    },
    calls: () => n,
  };
}

beforeEach(() => {
  state.rows.length = 0;
});

describe("runIdempotent", () => {
  it("首次调用执行 run 并缓存响应", async () => {
    const counter = countingRun();
    const first = await runIdempotent({
      ...BASE,
      requestHash: "hash-a",
      run: counter.run,
      now: new Date("2026-11-20T00:00:00.000Z"),
    });

    expect(first.replayed).toBe(false);
    expect(first.body).toEqual({ n: 1 });
    expect(counter.calls()).toBe(1);
    expect(state.rows[0]?.responseBody).toEqual({ n: 1 });
  });

  it("同键同体重放返回缓存且不再执行 run", async () => {
    const counter = countingRun();
    const now = new Date("2026-11-20T00:00:00.000Z");
    await runIdempotent({ ...BASE, requestHash: "hash-a", run: counter.run, now });
    const replay = await runIdempotent({ ...BASE, requestHash: "hash-a", run: counter.run, now });

    expect(replay.replayed).toBe(true);
    expect(replay.body).toEqual({ n: 1 });
    expect(counter.calls()).toBe(1);
  });

  it("同键异体抛 IDEMPOTENCY_CONFLICT", async () => {
    const counter = countingRun();
    const now = new Date("2026-11-20T00:00:00.000Z");
    await runIdempotent({ ...BASE, requestHash: "hash-a", run: counter.run, now });

    const error = await runIdempotent({
      ...BASE,
      requestHash: "hash-b",
      run: counter.run,
      now,
    }).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(IdempotencyDomainError);
    expect((error as InstanceType<typeof IdempotencyDomainError>).code).toBe("IDEMPOTENCY_CONFLICT");
    expect(counter.calls()).toBe(1);
  });

  it("过期后同键重新执行 run", async () => {
    const counter = countingRun();
    const first = new Date("2026-11-20T00:00:00.000Z");
    await runIdempotent({ ...BASE, requestHash: "hash-a", run: counter.run, now: first });

    const later = new Date(first.getTime() + 25 * 60 * 60 * 1000);
    const rerun = await runIdempotent({
      ...BASE,
      requestHash: "hash-b",
      run: counter.run,
      now: later,
    });

    expect(rerun.replayed).toBe(false);
    expect(rerun.body).toEqual({ n: 2 });
    expect(counter.calls()).toBe(2);
  });

  it("run 抛错时错误上抛，缓存不写入响应体", async () => {
    const now = new Date("2026-11-20T00:00:00.000Z");
    const error = await runIdempotent({
      ...BASE,
      requestHash: "hash-a",
      run: async () => {
        throw new Error("业务失败");
      },
      now,
    }).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("业务失败");
    expect(state.rows[0]?.responseBody ?? null).toBeNull();
  });
});
