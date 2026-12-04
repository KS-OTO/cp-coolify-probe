import type { SQL } from "drizzle-orm";

/**
 * 设备清单读模型单测（APP API-60）：游标宽容解码、keyset 分页与行归一。
 *
 * SQL 断言用 `renderSql` 把 Drizzle 片段拍平成文本——只锁**结构性**子句
 * （removed 过滤、排序、游标谓词、同意 join），不复述整条 SQL；真实库烟测
 * （`open_template_dev`）覆盖执行计划与驱动时间类型。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { encodeCursor, resetCursorCodec } from "@/lib/cursor";

import {
  countConsentedDevices,
  listAccountDevices,
  parseDeviceListCursor,
  readListedDevice,
  type DeviceListRow,
  type DevicesListQueryClient,
} from "./devices-list";

/** 测试密钥（≥32 字符；生产由 `CURSOR_SECRET` 注入） */
const SECRET = "cursor-test-secret-".padEnd(40, "0");

/** 可注入客户端：记录 SQL 片段并按调用次序返回夹具 */
interface FakeClient extends DevicesListQueryClient {
  /** 每次 `execute` 收到的片段（按调用次序） */
  queries: SQL[];
}

/**
 * 造查询替身。
 *
 * @param responses - 第 n 次调用返回的行
 * @returns 客户端与已收片段
 */
function fakeClient(...responses: unknown[][]): FakeClient {
  const queries: SQL[] = [];

  return {
    queries,
    execute: (query: SQL) => {
      queries.push(query);

      return Promise.resolve(responses[queries.length - 1] ?? []);
    },
  };
}

/**
 * Drizzle 片段 → 文本（参数值以 `String` 展开）。
 *
 * @param query - SQL 片段
 * @returns 可断言的近似 SQL 文本
 */
function renderSql(query: SQL): string {
  return query.queryChunks
    .map((chunk) => {
      if (typeof chunk === "string") return chunk;
      const nested = chunk as { queryChunks?: unknown; value?: unknown };
      if (Array.isArray(nested.queryChunks)) return renderSql(chunk as SQL);

      return String(nested.value ?? "");
    })
    .join(" ");
}

/**
 * 驱动行夹具（`last_seen_at`/`joined_at` 按 PG text 驱动语义用 ISO 串）。
 *
 * @param overrides - 覆盖字段
 * @returns 驱动行
 */
function row(overrides: Record<string, unknown> = {}): DeviceListRow {
  return {
    deviceId: "dev_01",
    accountId: "acc_01",
    name: "Pixel",
    role: "member",
    status: "active",
    platform: "android",
    appVersion: "2.0.0",
    lastSeenAt: "2026-11-20T00:00:00.000Z",
    joinedAt: "2026-11-01T00:00:00.000Z",
    statsConsentState: "granted",
    ...overrides,
  } as DeviceListRow;
}

beforeEach(() => {
  process.env.CURSOR_SECRET = SECRET;
  resetCursorCodec();
});

describe("parseDeviceListCursor", () => {
  it("未传/空串/乱码 → null（调用方回退首屏）", () => {
    expect(parseDeviceListCursor(undefined)).toBeNull();
    expect(parseDeviceListCursor("")).toBeNull();
    expect(parseDeviceListCursor("not-a-cursor")).toBeNull();
  });

  it("解码合法载荷（时间还原为 Date）", () => {
    const token = encodeCursor({ v: 1, lastSeenAt: "2026-11-19T00:00:00.000Z", deviceId: "dev_02" });

    expect(parseDeviceListCursor(token)).toEqual({
      lastSeenAt: new Date("2026-11-19T00:00:00.000Z"),
      deviceId: "dev_02",
    });
  });

  it("末页游标（lastSeenAt=null）保留空时间语义", () => {
    const token = encodeCursor({ v: 1, lastSeenAt: null, deviceId: "dev_09" });

    expect(parseDeviceListCursor(token)).toEqual({ lastSeenAt: null, deviceId: "dev_09" });
  });

  it("版本不符 / deviceId 缺失 / 时间非法 → null", () => {
    const badVersion = encodeCursor({ v: 2 as unknown as 1, lastSeenAt: null, deviceId: "dev_02" });
    const noId = encodeCursor({ v: 1, lastSeenAt: null, deviceId: "" });
    const badDate = encodeCursor({ v: 1, lastSeenAt: "not-a-date", deviceId: "dev_02" });

    expect(parseDeviceListCursor(badVersion)).toBeNull();
    expect(parseDeviceListCursor(noId)).toBeNull();
    expect(parseDeviceListCursor(badDate)).toBeNull();
  });
});

describe("listAccountDevices", () => {
  it("多取一行判下一页，游标取本页末行", async () => {
    const client = fakeClient([
      row(),
      row({ deviceId: "dev_02", lastSeenAt: "2026-11-19T00:00:00.000Z" }),
      row({ deviceId: "dev_03", lastSeenAt: "2026-11-18T00:00:00.000Z" }),
    ]);

    const page = await listAccountDevices({
      accountId: "acc_01",
      limit: 2,
      includeConsent: true,
      client,
    });

    expect(page.items.map((item) => item.deviceId)).toEqual(["dev_01", "dev_02"]);
    expect(page.nextCursor).not.toBeNull();
    expect(parseDeviceListCursor(page.nextCursor ?? undefined)).toEqual({
      lastSeenAt: new Date("2026-11-19T00:00:00.000Z"),
      deviceId: "dev_02",
    });
  });

  it("恰好一页 → 无下一页游标", async () => {
    const client = fakeClient([row(), row({ deviceId: "dev_02" })]);

    const page = await listAccountDevices({
      accountId: "acc_01",
      limit: 2,
      includeConsent: false,
      client,
    });

    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
  });

  it("行归一：时间转 Date，未知同意状态回落 unset", async () => {
    const client = fakeClient([row({ lastSeenAt: new Date("2026-11-20T01:00:00.000Z"), statsConsentState: "weird" })]);

    const page = await listAccountDevices({
      accountId: "acc_01",
      limit: 10,
      includeConsent: true,
      client,
    });

    expect(page.items[0]?.lastSeenAt).toEqual(new Date("2026-11-20T01:00:00.000Z"));
    expect(page.items[0]?.joinedAt).toEqual(new Date("2026-11-01T00:00:00.000Z"));
    expect(page.items[0]?.statsConsentState).toBe("unset");
  });

  it("SQL 锁定：removed 过滤 + 倒序空值末尾 + 同意 join", async () => {
    const client = fakeClient([]);

    await listAccountDevices({ accountId: "acc_01", limit: 5, includeConsent: true, client });

    const text = renderSql(client.queries[0] as SQL);
    expect(text).toContain("d.account_id");
    expect(text).toContain("d.status <> 'removed'");
    expect(text).toContain("ORDER BY d.last_seen_at DESC NULLS LAST, d.device_id DESC");
    expect(text).toContain("stats_consents AS c");
  });

  it("未请求 consent 时不 join 同意表，状态列为 NULL", async () => {
    const client = fakeClient([]);

    await listAccountDevices({ accountId: "acc_01", limit: 5, includeConsent: false, client });

    const text = renderSql(client.queries[0] as SQL);
    expect(text).not.toContain("stats_consents");
    expect(text).toContain('NULL::text AS "statsConsentState"');
  });

  it("时间游标 → 严格小于 + 空值兜底 + 同刻 deviceId 倒序", async () => {
    const client = fakeClient([]);

    await listAccountDevices({
      accountId: "acc_01",
      limit: 5,
      includeConsent: false,
      cursor: { lastSeenAt: new Date("2026-11-19T00:00:00.000Z"), deviceId: "dev_02" },
      client,
    });

    const text = renderSql(client.queries[0] as SQL);
    expect(text).toContain("d.last_seen_at <");
    expect(text).toContain("d.last_seen_at IS NULL");
    expect(text).toContain("d.last_seen_at =");
    expect(text).toContain("2026-11-19T00:00:00.000Z");
    expect(text).toContain("dev_02");
  });

  it("空时间游标 → 只在 NULL 区间内按 deviceId 续页", async () => {
    const client = fakeClient([]);

    await listAccountDevices({
      accountId: "acc_01",
      limit: 5,
      includeConsent: false,
      cursor: { lastSeenAt: null, deviceId: "dev_09" },
      client,
    });

    const text = renderSql(client.queries[0] as SQL);
    expect(text).toContain("d.last_seen_at IS NULL");
    expect(text).toContain("d.device_id <");
    expect(text).toContain("dev_09");
    expect(text).not.toContain("d.last_seen_at =");
  });
});

describe("readListedDevice", () => {
  it("不存在/已移除 → null（SQL 带 removed 过滤）", async () => {
    const client = fakeClient([]);

    const result = await readListedDevice("dev_01", false, client);

    expect(result).toBeNull();
    expect(renderSql(client.queries[0] as SQL)).toContain("d.status <> 'removed'");
  });

  it("单行归一并保留归属账号（越权判定在 procedure）", async () => {
    const client = fakeClient([row({ statsConsentState: "revoked" })]);

    const result = await readListedDevice("dev_01", true, client);

    expect(result).toMatchObject({
      deviceId: "dev_01",
      accountId: "acc_01",
      statsConsentState: "revoked",
    });
    expect(result?.lastSeenAt).toBeInstanceOf(Date);
  });
});

describe("countConsentedDevices", () => {
  it("计数按数字归一（驱动可能回传字符串）", async () => {
    const client = fakeClient([{ count: "3" }]);

    expect(await countConsentedDevices({ accountId: "acc_01" }, client)).toBe(3);
    expect(renderSql(client.queries[0] as SQL)).toContain("c.state = 'granted'");
    expect(renderSql(client.queries[0] as SQL)).toContain("d.status = 'active'");
    expect(renderSql(client.queries[0] as SQL)).toContain("d.account_id");
  });

  it("设备维度：额外按 device_id 过滤", async () => {
    const client = fakeClient([{ count: 1 }]);

    expect(await countConsentedDevices({ deviceId: "dev_01" }, client)).toBe(1);
    const text = renderSql(client.queries[0] as SQL);
    expect(text).toContain("d.device_id =");
    expect(text).not.toContain("d.account_id");
  });

  it("无行 → 0", async () => {
    const client = fakeClient([]);

    expect(await countConsentedDevices({ accountId: "acc_01" }, client)).toBe(0);
  });
});
