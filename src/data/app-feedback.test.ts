import { getTableName } from "drizzle-orm";

/**
 * 反馈数据访问单测（P3-04 / APP API-48）。
 *
 * 锁三件事：幂等读取带窗口与 limit 1、建单状态由库默认（不回写 `status`）、
 * 日限额计数转数字且无行时回 0。
 */
import { describe, expect, it } from "bun:test";

import { countFeedbackSince, createFeedback, readFeedbackByClientId } from "./app-feedback";

/** 替身记录 */
type Row = Record<string, unknown>;

/** 替身调用日志 */
interface Log {
  inserts: Array<{ table: string; values: Row }>;
  limits: number[];
}

/**
 * 可编程 drizzle 替身：`select` 回固定行，`insert` 记日志并回 `returning` 行。
 *
 * @param rows - `select`/`returning` 返回的行
 * @param log - 调用日志（写入）
 * @returns 最小 `DbClient`
 */
function fakeDb(rows: Row[], log: Log) {
  const builder = (table: string) => {
    const chain = {
      from: () => chain,
      where: () => chain,
      limit(size: number) {
        log.limits.push(size);
        return chain;
      },
      values(values: Row) {
        log.inserts.push({ table, values });
        return chain;
      },
      returning: async () => rows,
      // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        // oxlint-disable-next-line promise/prefer-await-to-then -- thenable 替身需再挂 then
        Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
  };

  return {
    select: () => builder("select"),
    insert: (table: unknown) => builder(getTableName(table as never)),
  };
}

/** 空日志 */
function emptyLog(): Log {
  return { inserts: [], limits: [] };
}

/** 库行 */
function row(overrides: Row = {}): Row {
  return {
    id: "fb_01",
    deviceId: "dev_01",
    accountId: null,
    clientFeedbackId: "018f8b7c-1a2b-7c3d-8e4f-0123456789ab",
    category: "bug",
    content: "闪退",
    contactEmail: null,
    page: "/settings",
    includeDiagnostics: false,
    diagnosticBundleId: null,
    traceId: null,
    appVersion: "2.0.0+20100",
    os: "Android 14",
    locale: "zh-CN",
    status: "received",
    createdAt: new Date("2026-11-21T02:00:00.000Z"),
    ...overrides,
  };
}

describe("readFeedbackByClientId", () => {
  it("命中时回记录（分类按契约类型）", async () => {
    const log = emptyLog();
    const record = await readFeedbackByClientId({
      deviceId: "dev_01",
      clientFeedbackId: "018f8b7c-1a2b-7c3d-8e4f-0123456789ab",
      since: new Date("2026-11-20T00:00:00.000Z"),
      client: fakeDb([row()], log) as never,
    });

    expect(record?.id).toBe("fb_01");
    expect(record?.category).toBe("bug");
    expect(log.limits).toEqual([1]);
  });

  it("窗口外无行回 null", async () => {
    const record = await readFeedbackByClientId({
      deviceId: "dev_01",
      clientFeedbackId: "018f8b7c-1a2b-7c3d-8e4f-0123456789ab",
      since: new Date(),
      client: fakeDb([], emptyLog()) as never,
    });
    expect(record).toBeNull();
  });
});

describe("createFeedback", () => {
  it("落库字段与入参一致，不自造 status", async () => {
    const log = emptyLog();
    const record = await createFeedback({
      id: "fb_02",
      deviceId: "dev_09",
      accountId: "acc_01",
      clientFeedbackId: "018f8b7c-1a2b-7c3d-8e4f-0123456789ab",
      category: "suggestion",
      content: "希望支持导出",
      contactEmail: "a@example.com",
      page: null,
      includeDiagnostics: true,
      diagnosticBundleId: "diag_01",
      traceId: "trace-1",
      appVersion: "2.0.0+20100",
      os: "iOS 18.1",
      locale: "zh-Hant",
      client: fakeDb([row({ id: "fb_02", category: "suggestion" })], log) as never,
    });

    expect(record.id).toBe("fb_02");
    expect(record.category).toBe("suggestion");
    const values = log.inserts[0]?.values ?? {};
    expect(log.inserts[0]?.table).toBe("app_feedback");
    expect(values).toMatchObject({
      id: "fb_02",
      deviceId: "dev_09",
      accountId: "acc_01",
      includeDiagnostics: true,
      diagnosticBundleId: "diag_01",
    });
    expect("status" in values).toBe(false);
  });

  it("库未回行时抛错（不静默产出半截记录）", async () => {
    const promise = createFeedback({
      id: "fb_03",
      deviceId: "dev_01",
      accountId: null,
      clientFeedbackId: "018f8b7c-1a2b-7c3d-8e4f-0123456789ab",
      category: "other",
      content: "x",
      contactEmail: null,
      page: null,
      includeDiagnostics: false,
      diagnosticBundleId: null,
      traceId: null,
      appVersion: "2.0.0",
      os: "Android 14",
      locale: "zh-CN",
      client: fakeDb([], emptyLog()) as never,
    });
    await expect(promise).rejects.toThrow("反馈写入未返回行");
  });
});

describe("countFeedbackSince", () => {
  it("聚合值转数字", async () => {
    const used = await countFeedbackSince({
      deviceId: "dev_01",
      since: new Date("2026-11-21T00:00:00.000Z"),
      client: fakeDb([{ value: 7 }], emptyLog()) as never,
    });
    expect(used).toBe(7);
  });

  it("无行回 0", async () => {
    const used = await countFeedbackSince({
      deviceId: "dev_01",
      since: new Date(),
      client: fakeDb([], emptyLog()) as never,
    });
    expect(used).toBe(0);
  });
});
