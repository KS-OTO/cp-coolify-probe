/**
 * 设备会话 drizzle 适配单测（P1-04）：行映射、插入列集、touch/revoke 条件更新。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

interface SessionRow {
  tokenHash: string;
  deviceId: string;
  accountId: string | null;
  consentEpoch: number;
  slidingExpiresAt: Date;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
}

const state = {
  rows: [] as SessionRow[],
  inserted: [] as unknown[],
  updated: [] as unknown[],
  /** `.returning()` 的编程返回值（revokeAll 的批量吊销行） */
  returning: [] as { tokenHash: string }[],
  whereCalls: 0,
};

/**
 * 构造 select 链（`.select().from().where().limit(1)`）。
 *
 * @returns 读取 state.rows 的链式替身
 */
function selectChain() {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: async () => state.rows,
  };
  return chain;
}

mock.module("@/db", () => ({
  db: {
    select: () => selectChain(),
    insert: () => ({
      values: async (values: unknown) => {
        state.inserted.push(values);
      },
    }),
    update: () => ({
      set: (values: unknown) => {
        state.updated.push(values);
        return {
          where: () => {
            state.whereCalls += 1;
            const chain = {
              returning: async () => state.returning,
              // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
              then: async <TResult1, TResult2>(
                onFulfilled?: ((value: undefined) => TResult1 | PromiseLike<TResult1>) | null,
                onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
              ): Promise<TResult1 | TResult2> => {
                try {
                  if (!onFulfilled) return undefined as TResult1;
                  return (await onFulfilled(undefined)) as TResult1;
                } catch (error) {
                  if (!onRejected) throw error;
                  return (await onRejected(error)) as TResult2;
                }
              },
            };
            return chain;
          },
        };
      },
    }),
  },
}));

const { createDrizzleDeviceSessionStore } = await import("./device-sessions");

/** 一行完整会话记录 */
function row(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    tokenHash: "a".repeat(64),
    deviceId: "dev_01",
    accountId: null,
    consentEpoch: 0,
    slidingExpiresAt: new Date("2027-01-01T00:00:00.000Z"),
    lastSeenAt: null,
    revokedAt: null,
    revokedReason: null,
    ...overrides,
  };
}

beforeEach(() => {
  state.rows = [];
  state.inserted = [];
  state.updated = [];
  state.whereCalls = 0;
  state.returning = [];
});

describe("createDrizzleDeviceSessionStore", () => {
  it("findByTokenHash：无行 → null", async () => {
    const store = createDrizzleDeviceSessionStore();
    expect(await store.findByTokenHash("a".repeat(64))).toBeNull();
  });

  it("findByTokenHash：行 → 完整 DeviceSessionRecord（含吊销字段）", async () => {
    const revokedAt = new Date("2026-11-01T00:00:00.000Z");
    state.rows = [row({ accountId: "acc_01", revokedAt, revokedReason: "rotated" })];
    const store = createDrizzleDeviceSessionStore();
    const record = await store.findByTokenHash("a".repeat(64));
    expect(record).toEqual({
      tokenHash: "a".repeat(64),
      deviceId: "dev_01",
      accountId: "acc_01",
      consentEpoch: 0,
      slidingExpiresAt: new Date("2027-01-01T00:00:00.000Z"),
      lastSeenAt: null,
      revokedAt,
      revokedReason: "rotated",
    });
  });

  it("insert：八列全量落库（明文令牌不在列表内）", async () => {
    const store = createDrizzleDeviceSessionStore();
    const at = new Date("2026-11-20T00:00:00.000Z");
    await store.insert({
      tokenHash: "b".repeat(64),
      deviceId: "dev_02",
      accountId: "acc_02",
      consentEpoch: 3,
      slidingExpiresAt: at,
      lastSeenAt: at,
      revokedAt: null,
      revokedReason: null,
    });
    expect(state.inserted).toHaveLength(1);
    expect(Object.keys(state.inserted[0] as Record<string, unknown>).toSorted()).toEqual([
      "accountId",
      "consentEpoch",
      "deviceId",
      "lastSeenAt",
      "revokedAt",
      "revokedReason",
      "slidingExpiresAt",
      "tokenHash",
    ]);
  });

  it("touch：只更新 lastSeenAt", async () => {
    const store = createDrizzleDeviceSessionStore();
    const at = new Date("2026-11-20T01:00:00.000Z");
    await store.touch("b".repeat(64), at);
    expect(state.updated).toEqual([{ lastSeenAt: at }]);
  });

  it("revoke：写 revokedAt/revokedReason 且限定未吊销行（幂等）", async () => {
    const store = createDrizzleDeviceSessionStore();
    const at = new Date("2026-11-20T02:00:00.000Z");
    await store.revoke("c".repeat(64), "rotated", at);
    expect(state.updated).toEqual([{ revokedAt: at, revokedReason: "rotated" }]);
    expect(state.whereCalls).toBe(1);
  });

  it("setConsentEpoch：只更新 consentEpoch，且按 tokenHash 限定", async () => {
    const store = createDrizzleDeviceSessionStore();

    await store.setConsentEpoch("d".repeat(64), 7);

    expect(state.updated).toEqual([{ consentEpoch: 7 }]);
    expect(state.whereCalls).toBe(1);
  });

  it("revokeAll：有未吊销会话 → 返回吊销时间", async () => {
    state.returning = [{ tokenHash: "a".repeat(64) }, { tokenHash: "b".repeat(64) }];
    const store = createDrizzleDeviceSessionStore();
    const at = new Date("2026-11-20T03:00:00.000Z");

    const result = await store.revokeAll("dev_01", "device_removed", at);

    expect(result).toEqual(at);
    expect(state.updated).toEqual([{ revokedAt: at, revokedReason: "device_removed" }]);
    expect(state.whereCalls).toBe(1);
  });

  it("revokeAll：无可吊销会话 → null（幂等，重复吊销不报错）", async () => {
    state.returning = [];
    const store = createDrizzleDeviceSessionStore();
    const at = new Date("2026-11-20T04:00:00.000Z");

    expect(await store.revokeAll("dev_01", "rotated", at)).toBeNull();
    expect(state.updated).toEqual([{ revokedAt: at, revokedReason: "rotated" }]);
  });
});
