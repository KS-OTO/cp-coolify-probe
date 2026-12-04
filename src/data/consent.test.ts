/**
 * 同意 DAL 单测（P1-10）：读缺省、首次落库、同值幂等、状态切换推进纪元。
 *
 * db 用可编程替身：只实现本 DAL 用到的链式方法，`transaction` 直接透传 tx，
 * 使「同值不推纪元」「切换 +1」这两条契约在无库环境下仍可断言。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

interface ConsentRow {
  consentId: string;
  deviceId: string;
  accountId: string | null;
  state: string;
  consentEpoch: number;
  policyVersion: string;
  consentVersion: string;
  consentedAt: Date;
  revokedAt: Date | null;
  updatedAt: Date;
}

const state = {
  current: null as ConsentRow | null,
  deviceRows: [] as Array<{ deviceId: string }>,
  inserts: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
};

/** 查询链（`readStatsConsent` 走 limit/for，`listConsentedDeviceIds` 走 innerJoin/orderBy） */
type SelectChain = {
  from: () => SelectChain;
  innerJoin: () => SelectChain;
  where: () => SelectChain;
  orderBy: () => Promise<Array<{ deviceId: string }>>;
  limit: () => Promise<ConsentRow[]>;
  for: () => Promise<ConsentRow[]>;
};

const selectChain = (): SelectChain => {
  const chain: SelectChain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: async () => state.deviceRows,
    limit: async () => (state.current === null ? [] : [state.current]),
    for: async () => (state.current === null ? [] : [state.current]),
  };
  return chain;
};

/** 单表链式替身：select/insert/update 都落在同一行夹具上 */
const tx = {
  select: selectChain,
  insert: () => ({
    values: (values: Record<string, unknown>) => ({
      returning: async () => {
        state.inserts.push(values);
        return [values];
      },
    }),
  }),
  update: () => ({
    set: (values: Record<string, unknown>) => ({
      where: () => ({
        returning: async () => {
          state.updates.push(values);
          return [{ ...state.current, ...values }];
        },
      }),
    }),
  }),
};

mock.module("@/db", () => ({
  db: {
    select: tx.select,
    transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  },
}));

const { listConsentedDeviceIds, readStatsConsent, writeStatsConsent } = await import("./consent");

const NOW = new Date("2026-11-20T10:00:00.000Z");

/** 已存在的同意行（granted，纪元 2） */
function existingRow(overrides: Partial<ConsentRow> = {}): ConsentRow {
  return {
    consentId: "con_01",
    deviceId: "dev_01",
    accountId: "acc_01",
    state: "granted",
    consentEpoch: 2,
    policyVersion: "rev_1",
    consentVersion: "cv_1",
    consentedAt: new Date("2026-11-19T00:00:00.000Z"),
    revokedAt: null,
    updatedAt: new Date("2026-11-19T00:00:00.000Z"),
    ...overrides,
  };
}

/** 写入入参 */
function writeInput(overrides: Record<string, unknown> = {}) {
  return {
    deviceId: "dev_01",
    accountId: "acc_01" as string | null,
    state: "granted" as const,
    policyVersion: "rev_1",
    consentVersion: "cv_1",
    now: NOW,
    ...overrides,
  };
}

beforeEach(() => {
  state.current = null;
  state.deviceRows = [];
  state.inserts = [];
  state.updates = [];
});

describe("readStatsConsent", () => {
  it("无行 → null", async () => {
    expect(await readStatsConsent("dev_01")).toBeNull();
  });

  it("有行 → 读模型只暴露契约字段", async () => {
    state.current = existingRow();
    const record = await readStatsConsent("dev_01");
    expect(record).toEqual({
      consentId: "con_01",
      deviceId: "dev_01",
      accountId: "acc_01",
      state: "granted",
      consentEpoch: 2,
      consentedAt: new Date("2026-11-19T00:00:00.000Z"),
      revokedAt: null,
    });
  });
});

describe("writeStatsConsent", () => {
  it("首次授予：插入纪元 1、consentId 带 con_ 前缀、changed=true", async () => {
    const { record, changed } = await writeStatsConsent(writeInput());
    expect(changed).toBe(true);
    expect(record.consentEpoch).toBe(1);
    expect(record.consentId.startsWith("con_")).toBe(true);
    expect(state.inserts[0]).toMatchObject({ deviceId: "dev_01", state: "granted", consentEpoch: 1 });
    expect(state.inserts[0]?.revokedAt).toBeNull();
  });

  it("首次即撤回：revokedAt 落 now，纪元仍为 1", async () => {
    const { record } = await writeStatsConsent(writeInput({ state: "revoked" }));
    expect(record.consentEpoch).toBe(1);
    expect(record.revokedAt).toEqual(NOW);
  });

  it("同状态重复：不推进纪元、不写库（changed=false）", async () => {
    state.current = existingRow();
    const { record, changed } = await writeStatsConsent(writeInput());
    expect(changed).toBe(false);
    expect(record.consentEpoch).toBe(2);
    expect(state.updates).toHaveLength(0);
  });

  it("授予 → 撤回：纪元 +1 且保留 consentedAt", async () => {
    state.current = existingRow();
    const { record, changed } = await writeStatsConsent(writeInput({ state: "revoked" }));
    expect(changed).toBe(true);
    expect(record.consentEpoch).toBe(3);
    expect(record.revokedAt).toEqual(NOW);
    expect(state.updates[0]).toMatchObject({ state: "revoked", consentEpoch: 3 });
    expect(state.updates[0]?.consentedAt).toEqual(new Date("2026-11-19T00:00:00.000Z"));
  });

  it("撤回 → 授予：清空 revokedAt 并刷新 consentedAt", async () => {
    state.current = existingRow({
      state: "revoked",
      revokedAt: new Date("2026-11-20T09:00:00.000Z"),
    });
    const { record } = await writeStatsConsent(writeInput());
    expect(record.consentEpoch).toBe(3);
    expect(record.revokedAt).toBeNull();
    expect(state.updates[0]?.consentedAt).toEqual(NOW);
  });
});

describe("listConsentedDeviceIds", () => {
  it("无已同意设备 → 空数组", async () => {
    expect(await listConsentedDeviceIds("acc_01")).toEqual([]);
  });

  it("有已同意设备 → 按查询顺序映射出 device_id 新数组", async () => {
    state.deviceRows = [{ deviceId: "dev_01" }, { deviceId: "dev_02" }];
    const ids = await listConsentedDeviceIds("acc_01");
    expect(ids).toEqual(["dev_01", "dev_02"]);
    expect(ids).not.toBe(state.deviceRows);
  });
});
