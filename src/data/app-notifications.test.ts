import { getTableName } from "drizzle-orm";

/**
 * 通知数据访问单测（P3-04 / APP API-36、API-37）。
 *
 * 锁四件事：列表带 limit 走 keyset、未读与可见计数强制转数、
 * 空 `ids` 不落库直接回 0、标记已读按目标状态写 `read_at`。
 */
import { describe, expect, it } from "bun:test";

import {
  countUnreadNotifications,
  countVisibleNotifications,
  listAppNotifications,
  markNotificationsRead,
} from "./app-notifications";

/** 替身记录 */
type Row = Record<string, unknown>;

/** 替身调用日志 */
interface Log {
  selects: string[];
  updates: Array<{ table: string; values: Row }>;
  limits: number[];
}

/**
 * 可编程 drizzle 替身：`select` 回固定行，`update` 记日志并回 `returning` 行。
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
      orderBy: () => chain,
      limit(size: number) {
        log.limits.push(size);
        return chain;
      },
      set(values: Row) {
        log.updates.push({ table, values });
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
    select() {
      log.selects.push("select");
      return builder("select");
    },
    update: (table: unknown) => builder(getTableName(table as never)),
  };
}

/** 空日志 */
function emptyLog(): Log {
  return { selects: [], updates: [], limits: [] };
}

/** 未读计数行 */
const unreadRow: Row[] = [{ value: 4 }];

describe("listAppNotifications", () => {
  it("透传 limit 并返回行", async () => {
    const log = emptyLog();
    const rows = await listAppNotifications({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      limit: 51,
      now: new Date("2026-11-21T00:00:00.000Z"),
      client: fakeDb([{ id: "ntf_01" }], log) as never,
    });

    expect(rows).toHaveLength(1);
    expect(log.limits).toEqual([51]);
  });

  it("带游标时仍走同一条查询（游标只进 where）", async () => {
    const log = emptyLog();
    await listAppNotifications({
      accountId: "acc_01",
      deviceId: null,
      scope: "group",
      limit: 10,
      cursor: { createdAt: new Date("2026-11-21T01:00:00.000Z"), notificationId: "ntf_09" },
      now: new Date("2026-11-21T02:00:00.000Z"),
      client: fakeDb([], log) as never,
    });

    expect(log.selects).toHaveLength(1);
    expect(log.limits).toEqual([10]);
  });
});

describe("计数", () => {
  it("未读计数把聚合值转成数字", async () => {
    const total = await countUnreadNotifications({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      now: new Date(),
      client: fakeDb(unreadRow, emptyLog()) as never,
    });
    expect(total).toBe(4);
  });

  it("无行时计数回 0（不抛）", async () => {
    const total = await countUnreadNotifications({
      accountId: "acc_01",
      deviceId: null,
      scope: "group",
      now: new Date(),
      client: fakeDb([], emptyLog()) as never,
    });
    expect(total).toBe(0);
  });

  it("可见计数：空 ids 直接回 0 且不查库", async () => {
    const log = emptyLog();
    const visible = await countVisibleNotifications({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      ids: [],
      now: new Date(),
      client: fakeDb(unreadRow, log) as never,
    });
    expect(visible).toBe(0);
    expect(log.selects).toHaveLength(0);
  });
});

describe("markNotificationsRead", () => {
  it("all=true：写目标状态与 read_at，回真实变更数", async () => {
    const log = emptyLog();
    const now = new Date("2026-11-21T03:00:00.000Z");
    const changed = await markNotificationsRead({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      ids: undefined,
      all: true,
      read: true,
      now,
      client: fakeDb([{ id: "ntf_01" }, { id: "ntf_02" }], log) as never,
    });

    expect(changed).toBe(2);
    expect(log.updates[0]?.table).toBe("app_notifications");
    expect(log.updates[0]?.values).toMatchObject({ read: true, readAt: now });
  });

  it("标记未读时 read_at 置空", async () => {
    const log = emptyLog();
    await markNotificationsRead({
      accountId: "acc_01",
      deviceId: null,
      scope: "group",
      ids: ["ntf_01"],
      all: false,
      read: false,
      now: new Date(),
      client: fakeDb([{ id: "ntf_01" }], log) as never,
    });
    expect(log.updates[0]?.values).toMatchObject({ read: false, readAt: null });
  });

  it("all=false 且无 ids：不落库直接回 0", async () => {
    const log = emptyLog();
    const changed = await markNotificationsRead({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      ids: [],
      all: false,
      read: true,
      now: new Date(),
      client: fakeDb([], log) as never,
    });
    expect(changed).toBe(0);
    expect(log.updates).toHaveLength(0);
  });

  it("无行被改时回 0（自然幂等）", async () => {
    const changed = await markNotificationsRead({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      ids: ["ntf_01"],
      all: false,
      read: true,
      now: new Date(),
      client: fakeDb([], emptyLog()) as never,
    });
    expect(changed).toBe(0);
  });
});

describe("self 视角下无绑定设备（仅账号级通知）", () => {
  it("列表把 device_id IS NULL 的通知纳入 self 视角", async () => {
    const log = emptyLog();
    const rows = await listAppNotifications({
      accountId: "acc_01",
      deviceId: null,
      scope: "self",
      unreadOnly: true,
      kind: "protection",
      cursor: undefined,
      limit: 51,
      now: new Date("2026-11-21T04:00:00.000Z"),
      client: fakeDb([{ id: "ntf_01" }], log) as never,
    });

    expect(rows).toHaveLength(1);
    expect(log.limits).toEqual([51]);
  });

  it("未读计数同样走 self 视角", async () => {
    const total = await countUnreadNotifications({
      accountId: "acc_01",
      deviceId: null,
      scope: "self",
      now: new Date(),
      client: fakeDb(unreadRow, emptyLog()) as never,
    });
    expect(total).toBe(4);
  });

  it("可见计数同样走 self 视角", async () => {
    const visible = await countVisibleNotifications({
      accountId: "acc_01",
      deviceId: null,
      scope: "self",
      ids: ["ntf_01", "ntf_02"],
      now: new Date(),
      client: fakeDb([{ value: 2 }], emptyLog()) as never,
    });
    expect(visible).toBe(2);
  });

  it("标记已读同样走 self 视角并回变更数", async () => {
    const changed = await markNotificationsRead({
      accountId: "acc_01",
      deviceId: null,
      scope: "self",
      ids: ["ntf_01"],
      all: false,
      read: true,
      now: new Date(),
      client: fakeDb([{ id: "ntf_01" }], emptyLog()) as never,
    });
    expect(changed).toBe(1);
  });
});

describe("countVisibleNotifications", () => {
  it("有 ids 时回可见条数", async () => {
    const log = emptyLog();
    const visible = await countVisibleNotifications({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "group",
      ids: ["ntf_01", "ntf_02", "ntf_03"],
      now: new Date(),
      client: fakeDb([{ value: 2 }], log) as never,
    });

    expect(visible).toBe(2);
    expect(log.selects).toHaveLength(1);
  });

  it("聚合无行时回 0", async () => {
    const visible = await countVisibleNotifications({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "group",
      ids: ["ntf_09"],
      now: new Date(),
      client: fakeDb([], emptyLog()) as never,
    });
    expect(visible).toBe(0);
  });
});

describe("markNotificationsRead：无 ids 且非 all", () => {
  it("ids 缺省时不落库直接回 0", async () => {
    const log = emptyLog();
    const changed = await markNotificationsRead({
      accountId: "acc_01",
      deviceId: "dev_01",
      scope: "self",
      ids: undefined,
      all: false,
      read: true,
      now: new Date(),
      client: fakeDb([{ id: "ntf_01" }], log) as never,
    });
    expect(changed).toBe(0);
    expect(log.updates).toHaveLength(0);
  });
});
