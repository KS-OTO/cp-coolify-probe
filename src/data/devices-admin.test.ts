/**
 * `src/data/devices-admin.ts` 单元测试（A13 设备成员 tab / 设备处置）。
 *
 * 覆盖：设备行映射、keyset 游标生成与解析（防串页）、解绑与强制下线的结果判定。
 * SQL 文本不复述——真实库烟测覆盖（`open_template_dev` 上 4 台设备、含 suspended）。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { encodeCursor, resetCursorCodec } from "@/lib/cursor";

import {
  forceLogoutAdminDevice,
  listAdminAccountDevices,
  parseAdminDeviceCursor,
  unbindAdminDevice,
  type AdminDeviceRow,
  type DevicesAdminQueryClient,
} from "./devices-admin";

/** 测试密钥（≥32 字符；生产由 `CURSOR_SECRET` 注入） */
const SECRET = "cursor-test-secret-".padEnd(40, "0");

/** 构造设备行（与 SQL 列别名对齐） */
function row(overrides: Partial<AdminDeviceRow> = {}): AdminDeviceRow {
  return {
    deviceId: "dev_01",
    name: "Alice 的 MacBook",
    platform: "macos",
    appVersion: "2.0.0",
    role: "master",
    status: "active",
    lastHeartbeatAt: new Date("2026-11-21T02:00:00Z"),
    lastSeenAt: new Date("2026-11-21T01:59:00Z"),
    joinedVia: "claim",
    joinedAt: new Date("2026-11-01T00:00:00Z"),
    endedAt: null,
    slotHeld: true,
    ...overrides,
  };
}

/**
 * 造一个返回固定行的客户端。
 *
 * @param rows - 每次调用都返回的行
 * @returns 客户端与调用次数
 */
function fakeClient(rows: unknown[]): DevicesAdminQueryClient & { calls: number } {
  const client = {
    calls: 0,
    execute: () => {
      client.calls += 1;

      return Promise.resolve(rows);
    },
  };

  return client;
}

describe("listAdminAccountDevices", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("映射设备行并回传游标", async () => {
    const client = fakeClient([row()]);
    const result = await listAdminAccountDevices({ accountId: "acc_01", limit: 20, client });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.deviceId).toBe("dev_01");
    expect(result.items[0]?.joinedVia).toBe("claim");
    expect(result.nextCursor).toBeNull();
  });

  it("有下一页时按末行生成可解析的游标", async () => {
    const client = fakeClient([
      row({ deviceId: "dev_01" }),
      row({ deviceId: "dev_02", lastSeenAt: new Date("2026-11-20T00:00:00Z") }),
    ]);
    const result = await listAdminAccountDevices({ accountId: "acc_01", limit: 1, client });

    expect(result.items.map((item) => item.deviceId)).toEqual(["dev_01"]);
    const parsed = parseAdminDeviceCursor(result.nextCursor ?? "");
    expect(parsed?.deviceId).toBe("dev_01");
    expect(parsed?.lastSeenAt).toBe("2026-11-21T01:59:00.000Z");
  });

  it("末行 lastSeenAt 为 null 时游标也带 null（NULLS LAST 段）", async () => {
    const client = fakeClient([
      row({ deviceId: "dev_01", lastSeenAt: null }),
      row({ deviceId: "dev_02", lastSeenAt: null }),
    ]);
    const result = await listAdminAccountDevices({ accountId: "acc_01", limit: 1, client });

    expect(result.nextCursor).not.toBeNull();
    const parsed = parseAdminDeviceCursor(result.nextCursor ?? "");
    expect(parsed?.lastSeenAt).toBeNull();
    expect(parsed?.deviceId).toBe("dev_01");
  });

  it("空结果不生成游标", async () => {
    const client = fakeClient([]);
    const result = await listAdminAccountDevices({ accountId: "acc_01", limit: 20, client });

    expect(result.items).toEqual([]);
    expect(result.nextCursor).toBeNull();
  });
});

describe("parseAdminDeviceCursor", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("接受合法游标", () => {
    const token = encodeCursor({
      v: 1,
      lastSeenAt: "2026-11-21T01:59:00.000Z",
      deviceId: "dev_01",
    });
    const parsed = parseAdminDeviceCursor(token);

    expect(parsed?.deviceId).toBe("dev_01");
  });

  it("非法串与版本不符返回 null", () => {
    expect(parseAdminDeviceCursor("not-a-cursor")).toBeNull();
    const wrongVersion = encodeCursor({
      v: 2,
      lastSeenAt: "2026-11-21T01:59:00.000Z",
      deviceId: "dev_01",
    });
    expect(parseAdminDeviceCursor(wrongVersion)).toBeNull();
  });

  it("缺少 deviceId 或时间非法返回 null", () => {
    expect(parseAdminDeviceCursor(encodeCursor({ v: 1, deviceId: "" }))).toBeNull();
    expect(parseAdminDeviceCursor(encodeCursor({ v: 1, deviceId: "dev_01", lastSeenAt: "not-a-date" }))).toBeNull();
  });
});

describe("unbindAdminDevice", () => {
  it("有关联被解除时 unbound 为 true", async () => {
    const client = fakeClient([{ unbound: 1 }]);
    const result = await unbindAdminDevice({
      accountId: "acc_01",
      deviceId: "dev_02",
      now: new Date("2026-11-21T03:00:00Z"),
      client,
    });

    expect(result.unbound).toBe(true);
  });

  it("已解绑或不存在时 unbound 为 false", async () => {
    const client = fakeClient([{ unbound: 0 }]);
    const result = await unbindAdminDevice({
      accountId: "acc_01",
      deviceId: "dev_02",
      now: new Date("2026-11-21T03:00:00Z"),
      client,
    });

    expect(result.unbound).toBe(false);
  });
});

describe("forceLogoutAdminDevice", () => {
  it("回传吊销的会话数", async () => {
    const client = fakeClient([{ revokedSessions: 2 }]);
    const result = await forceLogoutAdminDevice({
      deviceId: "dev_01",
      now: new Date("2026-11-21T03:00:00Z"),
      client,
    });

    expect(result.revokedSessions).toBe(2);
  });

  it("无会话时返回 0", async () => {
    const client = fakeClient([{ revokedSessions: 0 }]);
    const result = await forceLogoutAdminDevice({
      deviceId: "dev_01",
      now: new Date("2026-11-21T03:00:00Z"),
      client,
    });

    expect(result.revokedSessions).toBe(0);
  });
});

describe("筛选与游标分支", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("带状态、角色与关键字筛选时正常返回当前页", async () => {
    const client = fakeClient([row({ role: "member", status: "paused" })]);
    const result = await listAdminAccountDevices({
      accountId: "acc_01",
      status: "paused",
      role: "member",
      q: "Pixel",
      limit: 20,
      client,
    });

    expect(result.items[0]?.status).toBe("paused");
    expect(result.items[0]?.role).toBe("member");
  });

  it("带时间游标时按 keyset 继续（时间与 null 两段）", async () => {
    const withTime = await listAdminAccountDevices({
      accountId: "acc_01",
      cursor: { lastSeenAt: "2026-11-21T01:59:00.000Z", deviceId: "dev_00" },
      limit: 1,
      client: fakeClient([row(), row({ deviceId: "dev_02" })]),
    });

    expect(withTime.nextCursor).not.toBeNull();
    expect(parseAdminDeviceCursor(withTime.nextCursor)).toEqual({
      lastSeenAt: "2026-11-21T01:59:00.000Z",
      deviceId: "dev_01",
    });

    const nullSegment = await listAdminAccountDevices({
      accountId: "acc_01",
      cursor: { lastSeenAt: null, deviceId: "dev_00" },
      limit: 20,
      client: fakeClient([row()]),
    });

    expect(nullSegment.items).toHaveLength(1);
  });
});
