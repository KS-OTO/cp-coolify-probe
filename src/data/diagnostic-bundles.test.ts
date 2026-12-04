import { getTableName } from "drizzle-orm";

/**
 * 诊断包数据访问单测（P3-03 / APP API-79）。
 *
 * 用可编程链式替身锁住三件事：幂等查询带 7 天窗口、建单状态恒 `awaiting_upload`、
 * 状态迁移只在 `available` 时写 `verified_at`。
 */
import { describe, expect, it } from "bun:test";

import {
  createDiagnosticBundle,
  findDiagnosticBundle,
  markDiagnosticBundle,
  readDiagnosticBundle,
} from "./diagnostic-bundles";

/** 替身记录 */
type Row = Record<string, unknown>;

/** 替身调用日志 */
interface Log {
  selects: string[];
  inserts: Array<{ table: string; values: Row }>;
  updates: Array<{ table: string; values: Row }>;
}

/**
 * 可编程 drizzle 替身：`select` 回固定行，`insert`/`update` 记日志。
 *
 * @param rows - `select` 返回的行
 * @param log - 调用日志（写入）
 * @returns 最小 `DbClient`
 */
function fakeDb(rows: Row[], log: Log) {
  const builder = (table: string) => {
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => rows,
      values(values: Row) {
        log.inserts.push({ table, values });
        return chain;
      },
      set(values: Row) {
        log.updates.push({ table, values });
        return chain;
      },
      // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        // oxlint-disable-next-line promise/prefer-await-to-then -- thenable 替身需再挂 then
        Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
  };

  const tableOf = (table: unknown): string => getTableName(table as never);

  return {
    select: () => builder("select"),
    insert: (table: unknown) => builder(tableOf(table)),
    update: (table: unknown) => builder(tableOf(table)),
  };
}

/** 空日志 */
function emptyLog(): Log {
  return { selects: [], inserts: [], updates: [] };
}

/** 库行 */
function row(overrides: Row = {}): Row {
  return {
    id: "diag_01",
    deviceId: "dev_01",
    accountId: "acc_01",
    bundleSha256: "a".repeat(64),
    sizeBytes: 1024,
    includesLogs: true,
    bundleVersion: "1",
    sensitiveScanState: "passed",
    scannerVersion: "scan-1",
    findingCount: 0,
    status: "awaiting_upload",
    storageKey: "diagnostics/dev_01/diag_01.zip",
    createdAt: new Date("2026-11-20T00:00:00.000Z"),
    verifiedAt: null,
    ...overrides,
  };
}

describe("findDiagnosticBundle", () => {
  it("窗口内命中返回记录", async () => {
    const log = emptyLog();
    const record = await findDiagnosticBundle({
      deviceId: "dev_01",
      bundleSha256: "a".repeat(64),
      since: new Date("2026-11-13T00:00:00.000Z"),
      client: fakeDb([row()], log) as never,
    });
    expect(record?.id).toBe("diag_01");
    expect(record?.status).toBe("awaiting_upload");
  });

  it("无行返回 null", async () => {
    const log = emptyLog();
    const record = await findDiagnosticBundle({
      deviceId: "dev_01",
      bundleSha256: "b".repeat(64),
      since: new Date(),
      client: fakeDb([], log) as never,
    });
    expect(record).toBeNull();
  });
});

describe("createDiagnosticBundle", () => {
  it("状态恒 awaiting_upload，摘要与存储键原样落库", async () => {
    const log = emptyLog();
    const now = new Date("2026-11-20T10:00:00.000Z");
    const record = await createDiagnosticBundle({
      id: "diag_02",
      deviceId: "dev_01",
      accountId: null,
      bundleSha256: "c".repeat(64),
      sizeBytes: 2048,
      includesLogs: false,
      bundleVersion: null,
      sensitiveScanState: "skipped",
      scannerVersion: "scan-1",
      findingCount: 3,
      storageKey: "diagnostics/dev_01/diag_02.zip",
      now,
      client: fakeDb([], log) as never,
    });

    expect(record.status).toBe("awaiting_upload");
    expect(record.verifiedAt).toBeNull();
    expect(log.inserts).toHaveLength(1);
    expect(log.inserts[0]?.table).toBe("diagnostic_bundles");
    expect(log.inserts[0]?.values).toMatchObject({
      id: "diag_02",
      accountId: null,
      bundleSha256: "c".repeat(64),
      sizeBytes: 2048,
      status: "awaiting_upload",
      createdAt: now,
      updatedAt: now,
      verifiedAt: null,
    });
  });
});

describe("markDiagnosticBundle", () => {
  it("available 时写 verified_at", async () => {
    const log = emptyLog();
    const now = new Date("2026-11-20T11:00:00.000Z");
    await markDiagnosticBundle({
      id: "diag_01",
      status: "available",
      now,
      client: fakeDb([], log) as never,
    });
    expect(log.updates[0]?.values).toMatchObject({ status: "available", verifiedAt: now });
  });

  it("rejected 时不写 verified_at", async () => {
    const log = emptyLog();
    const now = new Date("2026-11-20T11:00:00.000Z");
    await markDiagnosticBundle({
      id: "diag_01",
      status: "rejected",
      now,
      client: fakeDb([], log) as never,
    });
    expect(log.updates[0]?.values).not.toHaveProperty("verifiedAt");
  });
});

describe("readDiagnosticBundle", () => {
  it("按标识读取并按业务状态返回记录", async () => {
    const log = emptyLog();
    const record = await readDiagnosticBundle({
      id: "diag_01",
      client: fakeDb([row({ status: "available" })], log) as never,
    });

    expect(record?.id).toBe("diag_01");
    expect(record?.status).toBe("available");
    expect(record?.bundleSha256).toBe("a".repeat(64));
  });

  it("带设备过滤时仍返回归属设备的记录", async () => {
    const log = emptyLog();
    const record = await readDiagnosticBundle({
      id: "diag_01",
      deviceId: "dev_01",
      client: fakeDb([row()], log) as never,
    });

    expect(record?.deviceId).toBe("dev_01");
    expect(record?.verifiedAt).toBeNull();
  });

  it("无行返回 null", async () => {
    const log = emptyLog();
    const record = await readDiagnosticBundle({
      id: "diag_missing",
      deviceId: "dev_99",
      client: fakeDb([], log) as never,
    });

    expect(record).toBeNull();
  });
});
