/**
 * `src/data/app-accounts-admin.ts` 单元测试（A12 列表）。
 *
 * 覆盖：行映射与派生计数、总数封顶、游标生成与解析（防串页）、空页行为。
 * SQL 本身由真实库烟测覆盖（`open_template_dev` 上 2 行命中、聚合值核对通过），
 * 这里不重复断言 SQL 文本。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { encodeCursor, resetCursorCodec } from "@/lib/cursor";

import { listAdminAppAccounts, parseAdminAccountCursor, type AdminQueryClient } from "./app-accounts-admin";

/** 测试密钥（≥32 字符；生产由 `CURSOR_SECRET` 注入） */
const SECRET = "cursor-test-secret-".padEnd(40, "0");

/** 构造行（与 SQL 别名对齐） */
function row(overrides: Record<string, unknown> = {}) {
  return {
    accountId: "acc_01",
    displayName: "Alice",
    emailMasked: "a***@example.com",
    locale: "zh-CN",
    timezone: "Asia/Shanghai",
    idpIssuer: "https://casdoor.test",
    lastAuthAt: new Date("2026-11-20T08:00:00Z"),
    createdAt: new Date("2026-11-01T00:00:00Z"),
    activeDevices: 2,
    totalDevices: 3,
    policyId: "pol_01",
    policyName: "默认防护",
    policyStatus: "active",
    grantedConsents: 2,
    revokedConsents: 1,
    unsetConsents: 0,
    ...overrides,
  };
}

/**
 * 造一个按序返回结果的客户端。
 *
 * @param rows - 第一次调用（分页）返回的行
 * @param total - 第二次调用（计数）返回的总数
 * @returns 客户端与调用记录
 */
function fakeClient(rows: unknown[], total: number): AdminQueryClient & { calls: number } {
  const client = {
    calls: 0,
    execute: () => {
      client.calls += 1;
      return Promise.resolve(client.calls === 1 ? rows : [{ total }]);
    },
  };
  return client;
}

describe("listAdminAppAccounts", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("映射行并回传总数", async () => {
    const client = fakeClient([row()], 1);
    const result = await listAdminAppAccounts({
      sort: "lastAuthAt",
      order: "desc",
      limit: 20,
      client,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.accountId).toBe("acc_01");
    expect(result.items[0]?.totalDevices).toBe(3);
    expect(result.total).toBe(1);
    expect(result.totalCapped).toBe(false);
    expect(result.nextCursor).toBeNull();
    expect(client.calls).toBe(2);
  });

  it("有下一页时按末行生成可解析的游标", async () => {
    const client = fakeClient([row({ accountId: "acc_01" }), row({ accountId: "acc_02" })], 5);
    const result = await listAdminAppAccounts({
      sort: "lastAuthAt",
      order: "desc",
      limit: 1,
      client,
    });

    expect(result.items.map((item) => item.accountId)).toEqual(["acc_01"]);
    expect(result.nextCursor).not.toBeNull();
    const parsed = parseAdminAccountCursor(result.nextCursor ?? "", {
      sort: "lastAuthAt",
      order: "desc",
    });
    expect(parsed?.accountId).toBe("acc_01");
    expect(parsed?.value).toBe("2026-11-20T08:00:00.000Z");
  });

  it("总数超过 10000 时截断并标记 totalCapped", async () => {
    const client = fakeClient([row()], 10_001);
    const result = await listAdminAppAccounts({
      sort: "createdAt",
      order: "asc",
      limit: 20,
      client,
    });

    expect(result.total).toBe(10_000);
    expect(result.totalCapped).toBe(true);
  });

  it("空结果不生成游标", async () => {
    const client = fakeClient([], 0);
    const result = await listAdminAppAccounts({
      sort: "lastAuthAt",
      order: "desc",
      limit: 20,
      client,
    });

    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.nextCursor).toBeNull();
  });
});

describe("parseAdminAccountCursor", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("排序字段或方向不匹配时拒绝（防串页）", () => {
    const token = encodeCursor({
      v: 1,
      sort: "createdAt",
      order: "asc",
      value: "2026-11-01T00:00:00.000Z",
      id: "acc_09",
    });

    expect(parseAdminAccountCursor(token, { sort: "createdAt", order: "asc" })?.accountId).toBe("acc_09");
    expect(parseAdminAccountCursor(token, { sort: "lastAuthAt", order: "asc" })).toBeNull();
    expect(parseAdminAccountCursor(token, { sort: "createdAt", order: "desc" })).toBeNull();
  });

  it("非法串与版本不符返回 null", () => {
    expect(parseAdminAccountCursor("not-a-cursor", { sort: "lastAuthAt", order: "desc" })).toBeNull();

    const noVersion = encodeCursor({ sort: "lastAuthAt", order: "desc", id: "acc_09", value: null });
    expect(parseAdminAccountCursor(noVersion, { sort: "lastAuthAt", order: "desc" })).toBeNull();
  });

  it("排序值为 null 的尾部游标可往返", () => {
    const token = encodeCursor({ v: 1, sort: "lastAuthAt", order: "desc", value: null, id: "acc_10" });
    const parsed = parseAdminAccountCursor(token, { sort: "lastAuthAt", order: "desc" });
    expect(parsed).toEqual({ value: null, accountId: "acc_10" });
  });
});

describe("筛选与游标分支", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("带关键字与建档窗口时正常返回当前页", async () => {
    const client = fakeClient([row()], 1);
    const result = await listAdminAppAccounts({
      q: "a_lice%",
      from: new Date("2026-10-01T00:00:00Z"),
      to: new Date("2026-11-30T00:00:00Z"),
      sort: "lastAuthAt",
      order: "desc",
      limit: 20,
      client,
    });

    expect(result.items).toHaveLength(1);
    expect(client.calls).toBe(2);
  });

  it("带时间游标（降序）时回传可解析的下一页游标", async () => {
    const client = fakeClient([row(), row({ accountId: "acc_02" })], 5);
    const result = await listAdminAppAccounts({
      sort: "lastAuthAt",
      order: "desc",
      cursor: { value: "2026-11-20T08:00:00.000Z", accountId: "acc_00" },
      limit: 1,
      client,
    });

    expect(result.nextCursor).not.toBeNull();
    expect(parseAdminAccountCursor(result.nextCursor, { sort: "lastAuthAt", order: "desc" })).toEqual({
      value: "2026-11-20T08:00:00.000Z",
      accountId: "acc_01",
    });
  });

  it("带时间游标（升序）时按升序语义继续查询", async () => {
    const client = fakeClient([row(), row({ accountId: "acc_02" })], 5);
    const result = await listAdminAppAccounts({
      sort: "createdAt",
      order: "asc",
      cursor: { value: "2026-10-01T00:00:00.000Z", accountId: "acc_00" },
      limit: 1,
      client,
    });

    expect(result.items).toHaveLength(1);
    expect(client.calls).toBe(2);
  });

  it("尾部游标时间为 null 时按 NULLS LAST 段继续（降序与升序）", async () => {
    for (const order of ["desc", "asc"] as const) {
      const client = fakeClient([row()], 1);
      const result = await listAdminAppAccounts({
        sort: "lastAuthAt",
        order,
        cursor: { value: null, accountId: "acc_00" },
        limit: 20,
        client,
      });

      expect(result.items).toHaveLength(1);
    }
  });

  it("末行排序值为 null 时游标以 null 编码，无下一页时不生成游标", async () => {
    const paged = await listAdminAppAccounts({
      sort: "lastAuthAt",
      order: "desc",
      limit: 1,
      client: fakeClient([row({ lastAuthAt: null }), row({ accountId: "acc_02" })], 5),
    });

    expect(paged.nextCursor).not.toBeNull();
    expect(parseAdminAccountCursor(paged.nextCursor, { sort: "lastAuthAt", order: "desc" })).toEqual({
      value: null,
      accountId: "acc_01",
    });

    const lastPage = await listAdminAppAccounts({
      sort: "lastAuthAt",
      order: "desc",
      limit: 5,
      client: fakeClient([row({ lastAuthAt: null })], 1),
    });

    expect(lastPage.nextCursor).toBeNull();
  });
});
