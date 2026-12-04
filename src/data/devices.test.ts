/**
 * 设备台账 DAL 单测（P1-04）：登记、读模型状态收敛、claim 全分支、换钥与计数。
 *
 * db 用可编程替身：select 按 `from(table)` 分流到 devices/links 两份夹具，
 * update 记为「全表更新」（夹具只有一台设备时与按主键更新等价）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DbClient } from "@/data/client";
import { devices as devicesTableRef, deviceAccountLinks as linksTableRef } from "@/db/schema/devices";

mock.module("server-only", () => ({}));

interface DeviceRow {
  deviceId: string;
  accountId: string | null;
  name: string;
  platform: string;
  appVersion: string | null;
  role: string;
  status: string;
  publicKeySpki: string | null;
  createdAt: Date;
  lastSeenAt: Date | null;
  updatedAt: Date;
}

interface LinkRow {
  linkId: string;
  deviceId: string;
  accountId: string;
  status: string;
  joinedVia: string;
  joinedAt: Date;
  endedAt: Date | null;
}
const DEVICES = Symbol("devices");
const LINKS = Symbol("deviceAccountLinks");

const state = {
  devices: [] as DeviceRow[],
  links: [] as LinkRow[],
  inserts: [] as { table: symbol; values: Record<string, unknown> }[],
  updates: [] as { table: symbol; values: Record<string, unknown> }[],
  /** `.returning()` 的编程返回值（CAS 命中/未命中、批量吊销行数） */
  updateReturning: [] as unknown[],
};

/**
 * 构造链式替身：`from` 决定结果集，`limit`/`for`/`then` 均返回该结果集。
 *
 * @param table - 目标表标识
 * @returns 可 await 的链
 */
function chainFor(table: symbol) {
  const rows = () => (table === DEVICES ? state.devices : state.links);
  // 快照隔离：真实驱动读到的结果集不随后续 insert 变化（claim 依赖此语义判 reactivated）
  const snapshot = () => [...rows()];
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: async () => snapshot(),
    for: async () => snapshot(),
    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then: async <TResult1, TResult2>(
      onFulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
      onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> => {
      try {
        const value = snapshot();
        if (onFulfilled === undefined || onFulfilled === null) return value as TResult1 | TResult2;
        return await onFulfilled(value);
      } catch (error) {
        if (onRejected === undefined || onRejected === null) throw error;
        return await onRejected(error);
      }
    },
  };
  return chain;
}

const tableSymbols = new Map<unknown, symbol>([
  [devicesTableRef, DEVICES],
  [linksTableRef, LINKS],
]);
/** 由 schema 导出的 table 对象 → 内部标识 */
function resolveTable(table: unknown): symbol {
  return tableSymbols.get(table) ?? DEVICES;
}
/**
 * update 链：`where` 之后既可直接 await（无 returning），也可 `.returning()`。
 *
 * @param table - 目标表标识
 * @returns `set(...).where(...)` 链
 */
function updateChain(table: symbol) {
  return {
    set: (values: Record<string, unknown>) => {
      state.updates.push({ table, values });
      if (table === DEVICES) {
        state.devices = state.devices.map((row) => ({ ...row, ...values }) as DeviceRow);
      }
      const result = (): unknown[] => [...state.updateReturning];
      const chain = {
        returning: async () => result(),
        // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
        then: async <TResult1, TResult2>(
          onFulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
          onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ): Promise<TResult1 | TResult2> => {
          try {
            const value = result();
            if (onFulfilled === undefined || onFulfilled === null) {
              return value as TResult1 | TResult2;
            }
            return await onFulfilled(value);
          } catch (error) {
            if (onRejected === undefined || onRejected === null) throw error;
            return await onRejected(error);
          }
        },
      };
      return { where: () => chain };
    },
  };
}

/**
 * 外部事务替身（覆盖 `resolveClient(client)` 的传入分支）。
 *
 * @param options - 读返回行与 update returning 行
 * @returns 客户端与调用记录
 */
function clientFacade(options: { rows?: unknown[]; returning?: unknown[] } = {}) {
  const calls = {
    selects: 0,
    updates: 0,
    updateTables: [] as symbol[],
    updateValues: [] as Record<string, unknown>[],
  };
  const updateWhere = { returning: async () => options.returning ?? [] };
  const client = {
    select: () => {
      calls.selects += 1;
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: async () => options.rows ?? [],
      };
      return chain;
    },
    insert: () => ({ values: async () => undefined }),
    update: (table: unknown) => {
      calls.updates += 1;
      calls.updateTables.push(resolveTable(table));
      return {
        set: (values: Record<string, unknown>) => {
          calls.updateValues.push(values);
          return { where: () => updateWhere };
        },
      };
    },
    delete: () => ({ where: async () => undefined }),
    execute: async () => undefined,
  };
  return { client: client as unknown as DbClient, calls };
}

const fakeDb = {
  select: (fields?: unknown) => {
    void fields;
    return {
      from: (table: unknown) => chainFor(resolveTable(table)),
    };
  },
  insert: (table: unknown) => ({
    values: async (values: Record<string, unknown>) => {
      state.inserts.push({ table: resolveTable(table), values });
      if (resolveTable(table) === LINKS) state.links.push(values as unknown as LinkRow);
    },
  }),
  update: (table: unknown) => updateChain(resolveTable(table)),
  transaction: async <T>(fn: (tx: typeof fakeDb) => Promise<T>): Promise<T> => fn(fakeDb),
};

mock.module("@/db", () => ({ db: fakeDb }));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）
const {
  claimDevice,
  clearResumeCode,
  closeAccountLink,
  countAccountDevices,
  countActiveLinks,
  DeviceDomainError,
  listAccountDeviceIds,
  readDevice,
  readDeviceLifecycle,
  recordHeartbeat,
  registerDevice,
  rotateDevicePublicKey,
  transitionDeviceStatus,
  writeResumeCode,
} = await import("./devices");

/** 一台 active 设备夹具 */
function device(overrides: Partial<DeviceRow> = {}): DeviceRow {
  return {
    deviceId: "dev_01",
    accountId: null,
    name: "pixel",
    platform: "android",
    appVersion: "2.0.0",
    role: "member",
    status: "active",
    publicKeySpki: "PK",
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    lastSeenAt: null,
    updatedAt: new Date("2026-11-01T00:00:00.000Z"),
    ...overrides,
  };
}
/** 生命周期行夹具（含自救码材料与额度标记） */
interface LifecycleRow extends DeviceRow {
  resumeCodeHash: string | null;
  resumeCodeExpiresAt: Date | null;
  slotHeld: boolean;
}
function lifecycleRow(overrides: Partial<LifecycleRow> = {}): LifecycleRow {
  return {
    ...device(),
    resumeCodeHash: null,
    resumeCodeExpiresAt: null,
    slotHeld: true,
    ...overrides,
  };
}

beforeEach(() => {
  state.devices = [];
  state.links = [];
  state.inserts = [];
  state.updates = [];
  state.updateReturning = [];
});

describe("registerDevice", () => {
  it("生成 dev_ 前缀 ULID，缺省名 = 平台-device，返回 ISO 登记时间", async () => {
    const result = await registerDevice({
      platform: "android",
      appVersion: "2.0.0",
      deviceModel: "Pixel 9",
      deviceType: "phone",
      deviceName: null,
      publicKeySpki: "PK",
    });
    expect(result.deviceId).toMatch(/^dev_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(new Date(result.createdAt).toISOString()).toBe(result.createdAt);
    expect(state.inserts).toHaveLength(1);
    expect(state.inserts[0]!.values).toMatchObject({
      deviceId: result.deviceId,
      name: "android-device",
      role: "member",
      status: "active",
      publicKeySpki: "PK",
      deviceModel: "Pixel 9",
      deviceType: "phone",
    });
  });

  it("显式名超 32 码点 → 截断（契约 1~32）", async () => {
    await registerDevice({
      platform: "windows",
      appVersion: null,
      deviceName: "0123456789012345678901234567890123456789",
      publicKeySpki: "PK",
    });
    expect((state.inserts[0]!.values.name as string).length).toBe(32);
  });
});

describe("readDevice", () => {
  it("无行 → null", async () => {
    expect(await readDevice("dev_missing")).toBeNull();
  });

  it("未知状态按 removed 收敛（fail-closed）", async () => {
    state.devices = [device({ status: "weird" })];
    const record = await readDevice("dev_01");
    expect(record?.status).toBe("removed");
    expect(record).not.toHaveProperty("tokenHash");
  });
});

describe("claimDevice", () => {
  it("设备不存在 → NOT_FOUND", async () => {
    const error = await claimDevice({ deviceId: "dev_missing", accountId: "acc_1" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeviceDomainError);
    expect((error as InstanceType<typeof DeviceDomainError>).code).toBe("NOT_FOUND");
  });

  it("已移除 → NOT_FOUND（与不存在同响应）", async () => {
    state.devices = [device({ status: "removed" })];
    const error = await claimDevice({ deviceId: "dev_01", accountId: "acc_1" }).catch((e: unknown) => e);
    expect((error as InstanceType<typeof DeviceDomainError>).code).toBe("NOT_FOUND");
  });

  it("暂停 → DEVICE_STATE_FORBIDDEN", async () => {
    state.devices = [device({ status: "suspended" })];
    const error = await claimDevice({ deviceId: "dev_01", accountId: "acc_1" }).catch((e: unknown) => e);
    expect((error as InstanceType<typeof DeviceDomainError>).code).toBe("DEVICE_STATE_FORBIDDEN");
  });

  it("同账号重复 claim → 幂等返回首次 joinedAt 且不新增关联", async () => {
    const joinedAt = new Date("2026-11-10T00:00:00.000Z");
    state.devices = [device({ accountId: "acc_1" })];
    state.links = [
      {
        linkId: "link_01",
        deviceId: "dev_01",
        accountId: "acc_1",
        status: "active",
        joinedVia: "claim",
        joinedAt,
        endedAt: null,
      },
    ];
    const result = await claimDevice({ deviceId: "dev_01", accountId: "acc_1" });
    expect(result.joinedAt).toEqual(joinedAt);
    expect(result.reactivated).toBe(false);
    expect(state.inserts).toHaveLength(0);
  });

  it("已被其他账号绑定 → LINK_CONFLICT", async () => {
    state.devices = [device({ accountId: "acc_other" })];
    state.links = [
      {
        linkId: "link_01",
        deviceId: "dev_01",
        accountId: "acc_other",
        status: "active",
        joinedVia: "claim",
        joinedAt: new Date("2026-11-10T00:00:00.000Z"),
        endedAt: null,
      },
    ];
    const error = await claimDevice({ deviceId: "dev_01", accountId: "acc_1" }).catch((e: unknown) => e);
    expect((error as InstanceType<typeof DeviceDomainError>).code).toBe("LINK_CONFLICT");
  });

  it("首次认领 → 建 link_ 关联 + 回填设备 accountId，reactivated=false", async () => {
    state.devices = [device()];
    const result = await claimDevice({ deviceId: "dev_01", accountId: "acc_1" });
    expect(result.reactivated).toBe(false);
    expect(state.inserts).toHaveLength(1);
    expect(state.inserts[0]!.values).toMatchObject({
      deviceId: "dev_01",
      accountId: "acc_1",
      status: "active",
      joinedVia: "claim",
    });
    expect(state.inserts[0]!.values.linkId).toMatch(/^link_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(state.devices[0]!.accountId).toBe("acc_1");
  });

  it("历史有关联（均已结束）→ 重新认领 reactivated=true", async () => {
    state.devices = [device()];
    state.links = [
      {
        linkId: "link_old",
        deviceId: "dev_01",
        accountId: "acc_1",
        status: "ended",
        joinedVia: "claim",
        joinedAt: new Date("2026-11-01T00:00:00.000Z"),
        endedAt: new Date("2026-11-02T00:00:00.000Z"),
      },
    ];
    const result = await claimDevice({ deviceId: "dev_01", accountId: "acc_1" });
    expect(result.reactivated).toBe(true);
  });
});

describe("rotateDevicePublicKey / countActiveLinks", () => {
  it("换钥只更新 publicKeySpki 与 updatedAt", async () => {
    state.devices = [device()];
    await rotateDevicePublicKey({ deviceId: "dev_01", publicKeySpki: "NEW_PK" });
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]!.values).toMatchObject({ publicKeySpki: "NEW_PK" });
    expect(state.devices[0]!.publicKeySpki).toBe("NEW_PK");
  });

  it("countActiveLinks 返回关联行数（席位口径）", async () => {
    state.links = [
      {
        linkId: "link_01",
        deviceId: "dev_01",
        accountId: "acc_1",
        status: "active",
        joinedVia: "claim",
        joinedAt: new Date("2026-11-01T00:00:00.000Z"),
        endedAt: null,
      },
      {
        linkId: "link_02",
        deviceId: "dev_02",
        accountId: "acc_1",
        status: "active",
        joinedVia: "claim",
        joinedAt: new Date("2026-11-01T00:00:00.000Z"),
        endedAt: null,
      },
    ];
    expect(await countActiveLinks("acc_1")).toBe(2);
  });
});

describe("recordHeartbeat（C-21：心跳只写 last_heartbeat_at，last_seen_at 24h 节流）", () => {
  it("写两条 update：last_heartbeat_at 每次、last_seen_at 独立且带 24h 条件", async () => {
    state.devices = [device({ lastSeenAt: null })];
    const now = new Date("2026-11-20T10:00:00.000Z");

    await recordHeartbeat({
      deviceId: "dev_01",
      now,
      appVersion: "2.0.1",
      platform: "android",
      deviceModel: "Pixel 9",
      deviceType: "phone",
    });

    expect(state.updates).toHaveLength(2);
    expect(state.updates[0]?.values).toEqual({
      lastHeartbeatAt: now,
      appVersion: "2.0.1",
      platform: "android",
      deviceModel: "Pixel 9",
      deviceType: "phone",
      updatedAt: now,
    });
    expect(state.updates[1]?.values).toEqual({ lastSeenAt: now });
  });

  it("设备不存在也不抛错（幂等写，缺失行交给上层 404 判定）", async () => {
    state.devices = [];
    await expect(
      recordHeartbeat({ deviceId: "dev_missing", now: new Date("2026-11-20T10:00:00.000Z") }),
    ).resolves.toBeUndefined();
  });
});

describe("countAccountDevices / listAccountDeviceIds", () => {
  it("countAccountDevices 返回 active 设备行数（统计口径）", async () => {
    state.devices = [device({ deviceId: "dev_01" }), device({ deviceId: "dev_02" })];
    expect(await countAccountDevices("acc_1")).toBe(2);
  });

  it("countAccountDevices 账号无设备 → 0", async () => {
    expect(await countAccountDevices("acc_missing")).toBe(0);
  });

  it("listAccountDeviceIds 返回未移除设备标识（含已暂停）", async () => {
    state.devices = [device({ deviceId: "dev_01" }), device({ deviceId: "dev_02", status: "suspended" })];
    expect(await listAccountDeviceIds("acc_1")).toEqual(["dev_01", "dev_02"]);
  });

  it("listAccountDeviceIds 账号无设备 → 空数组", async () => {
    expect(await listAccountDeviceIds("acc_missing")).toEqual([]);
  });
});

describe("readDeviceLifecycle", () => {
  it("无行 → null", async () => {
    expect(await readDeviceLifecycle("dev_missing")).toBeNull();
  });

  it("返回自救码材料与额度标记，未知状态收敛为 removed", async () => {
    const expiresAt = new Date("2026-11-21T00:00:00.000Z");
    state.devices = [lifecycleRow({ status: "paused", resumeCodeHash: "hash", resumeCodeExpiresAt: expiresAt })];

    const record = await readDeviceLifecycle("dev_01");

    expect(record).toMatchObject({
      deviceId: "dev_01",
      status: "removed",
      resumeCodeHash: "hash",
      resumeCodeExpiresAt: expiresAt,
      slotHeld: true,
    });
  });

  it("known 状态原样返回（suspended 不被收敛）", async () => {
    state.devices = [lifecycleRow({ status: "suspended", slotHeld: false })];
    const record = await readDeviceLifecycle("dev_01");
    expect(record?.status).toBe("suspended");
    expect(record?.slotHeld).toBe(false);
  });

  it("传外部事务时读该事务（不回落连接池）", async () => {
    const { client, calls } = clientFacade({ rows: [lifecycleRow({ status: "active" })] });

    const record = await readDeviceLifecycle("dev_01", client);

    expect(record?.status).toBe("active");
    expect(calls.selects).toBe(1);
  });
});

describe("transitionDeviceStatus（CAS）", () => {
  const now = new Date("2026-11-21T00:00:00.000Z");

  it("命中前置状态 → 写 status/updatedAt，releaseSlot 时清 slotHeld", async () => {
    state.devices = [device()];
    state.updateReturning = [{ deviceId: "dev_01" }];

    await transitionDeviceStatus({
      deviceId: "dev_01",
      from: ["active"],
      to: "removed",
      releaseSlot: true,
      now,
    });

    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]!.values).toEqual({
      status: "removed",
      updatedAt: now,
      slotHeld: false,
    });
    expect(state.devices[0]!.status).toBe("removed");
  });

  it("不释放额度时不写 slotHeld", async () => {
    state.updateReturning = [{ deviceId: "dev_01" }];

    await transitionDeviceStatus({
      deviceId: "dev_01",
      from: ["active"],
      to: "suspended",
      releaseSlot: false,
      now,
    });

    expect(state.updates[0]!.values).toEqual({ status: "suspended", updatedAt: now });
    expect(state.updates[0]!.values).not.toHaveProperty("slotHeld");
  });

  it("CAS 未命中（无返回行）→ NOT_FOUND（与不存在同响应）", async () => {
    state.updateReturning = [];

    const error = await transitionDeviceStatus({
      deviceId: "dev_01",
      from: ["active"],
      to: "removed",
      releaseSlot: true,
      now,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DeviceDomainError);
    expect((error as InstanceType<typeof DeviceDomainError>).code).toBe("NOT_FOUND");
  });

  it("传外部事务时写该事务，连接池无写", async () => {
    const { client, calls } = clientFacade({ returning: [{ deviceId: "dev_01" }] });

    await transitionDeviceStatus({
      deviceId: "dev_01",
      from: ["suspended"],
      to: "active",
      releaseSlot: false,
      now,
      client,
    });

    expect(state.updates).toHaveLength(0);
    expect(calls.updateTables).toEqual([DEVICES]);
    expect(calls.updateValues).toEqual([{ status: "active", updatedAt: now }]);
  });
});

describe("writeResumeCode / clearResumeCode / closeAccountLink", () => {
  const now = new Date("2026-11-21T00:00:00.000Z");

  it("writeResumeCode 写哈希、过期时间与 updatedAt", async () => {
    const expiresAt = new Date("2026-11-22T00:00:00.000Z");

    await writeResumeCode({ deviceId: "dev_01", hash: "hash", expiresAt, now });

    expect(state.updates).toEqual([
      {
        table: DEVICES,
        values: { resumeCodeHash: "hash", resumeCodeExpiresAt: expiresAt, updatedAt: now },
      },
    ]);
  });

  it("writeResumeCode 传外部事务时写该事务", async () => {
    const { client, calls } = clientFacade();
    const expiresAt = new Date("2026-11-22T00:00:00.000Z");

    await writeResumeCode({ deviceId: "dev_01", hash: "hash", expiresAt, now, client });

    expect(state.updates).toHaveLength(0);
    expect(calls.updateValues).toEqual([{ resumeCodeHash: "hash", resumeCodeExpiresAt: expiresAt, updatedAt: now }]);
  });

  it("clearResumeCode 置空哈希与过期时间（一次性作废）", async () => {
    await clearResumeCode({ deviceId: "dev_01", now });

    expect(state.updates).toEqual([
      {
        table: DEVICES,
        values: { resumeCodeHash: null, resumeCodeExpiresAt: null, updatedAt: now },
      },
    ]);
  });

  it("closeAccountLink remove → removed，只动关联表", async () => {
    await closeAccountLink({ deviceId: "dev_01", to: "removed", now });

    expect(state.updates).toEqual([{ table: LINKS, values: { status: "removed", endedAt: now } }]);
  });

  it("closeAccountLink leave → left", async () => {
    await closeAccountLink({ deviceId: "dev_01", to: "left", now });

    expect(state.updates).toEqual([{ table: LINKS, values: { status: "left", endedAt: now } }]);
  });

  it("closeAccountLink 传外部事务时写该事务", async () => {
    const { client, calls } = clientFacade();

    await closeAccountLink({ deviceId: "dev_01", to: "left", now, client });

    expect(state.updates).toHaveLength(0);
    expect(calls.updateTables).toEqual([LINKS]);
    expect(calls.updateValues).toEqual([{ status: "left", endedAt: now }]);
  });
});
