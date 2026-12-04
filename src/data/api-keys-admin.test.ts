/**
 * 管理台 API Key 列表 DAL 测试（归属类型 / 组织名 / 创建人 / 归属人补齐）。
 *
 * 覆盖：
 * - 插件组织 Key：configId=organization、referenceId=orgId、organizationName 与
 *   metadata.createdBy 对应归属人
 * - 插件用户 Key：configId=default、归属人=referenceId 用户
 * - 组织 Key 缺少 createdBy：owner=null（UI 展示「创建人未知」的数据口径）
 * - legacy 行：configId=default、createdBy=null、归属人=userId
 * - 按创建时间倒序、截断 100 条、DTO 不泄漏 keyHash
 *
 * @remarks 通过 mock.module 隔离数据库；仅断言外部行为（查询顺序、返回结构）。
 */
import { beforeEach, describe, it, expect, mock } from "bun:test";

mock.module("server-only", () => ({}));

const selectMock = mock();
const updateMock = mock();

/** 构造可 await 的链式查询 mock（终端返回预置行数组） */
function chain(rows: unknown[] = []) {
  const node: Record<string, unknown> = {
    from: () => node,
    set: () => node,
    where: () => node,
    orderBy: () => node,
    limit: () => node,
    returning: () => rows,
    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then: (resolve: (value: unknown[]) => void) => resolve(rows),
  };
  return node as never;
}

beforeEach(() => {
  selectMock.mockReset();
  selectMock.mockImplementation(() => chain());
  updateMock.mockReset();
  updateMock.mockImplementation(() => chain());
  mock.module("@/db", () => ({ db: { select: selectMock, update: updateMock } }));
});

/** 预置后续 select 查询的返回行（与实现中的查询顺序一致） */
function queueSelect(...rowSets: unknown[][]) {
  for (const rows of rowSets) {
    selectMock.mockImplementationOnce(() => chain(rows));
  }
}

/** better-auth apikey 插件行 */
function pluginRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    configId: "default",
    name: "CI Key",
    start: "cp_liv",
    prefix: "cp_live_",
    referenceId: "user-1",
    key: "hashed-key-should-not-leak",
    enabled: true,
    rateLimitEnabled: true,
    rateLimitTimeWindow: 60_000,
    rateLimitMax: 100,
    requestCount: 0,
    remaining: null,
    refillAmount: null,
    refillInterval: null,
    lastRefillAt: null,
    lastRequest: null,
    expiresAt: null,
    createdAt: new Date("2026-09-01"),
    updatedAt: new Date("2026-09-02"),
    permissions: null,
    metadata: JSON.stringify({ createdBy: "user-1", createdVia: "manual" }),
    ...overrides,
  };
}

const legacyRow = {
  id: "key-legacy",
  userId: "user-9",
  name: "历史 Key",
  prefix: "otb_live_",
  keyHash: "hash-should-not-leak",
  lastUsedAt: null,
  expiresAt: null,
  status: "active",
  createdVia: "manual",
  createdAt: new Date("2026-08-01"),
  revokedAt: null,
};

const { pageApiKeysForAdmin, setApiKeyCreatedBy } = await import("./api-keys-admin");

/** 默认分页查询（第 1 页 / 20 条 / 无搜索） */
const DEFAULT_QUERY = { page: 1, pageSize: 20, search: null } as const;

describe("pageApiKeysForAdmin（管理台分页 + 归属补齐）", () => {
  it("组织 Key：补齐组织名与 metadata.createdBy 对应归属人", async () => {
    queueSelect(
      [
        pluginRow({
          id: "org-key",
          configId: "organization",
          referenceId: "org-1",
          metadata: JSON.stringify({ createdBy: "user-2", createdVia: "manual" }),
        }),
      ],
      [],
      [{ id: "user-2", name: "签发人", email: "creator@example.com" }],
      [{ id: "org-1", name: "华东研发中心" }],
    );

    const page = await pageApiKeysForAdmin(DEFAULT_QUERY);

    expect(page.total).toBe(1);
    expect(page.capped).toBe(false);
    expect(page.items[0]).toMatchObject({
      id: "org-key",
      configId: "organization",
      referenceId: "org-1",
      createdBy: "user-2",
      organizationId: "org-1",
      organizationName: "华东研发中心",
      owner: { id: "user-2", name: "签发人", email: "creator@example.com" },
    });
  });

  it("用户 Key：归属人为 referenceId 用户，组织字段为空", async () => {
    queueSelect(
      [pluginRow({ id: "user-key", referenceId: "user-1" })],
      [],
      [{ id: "user-1", name: "张三", email: null }],
    );

    const page = await pageApiKeysForAdmin(DEFAULT_QUERY);

    expect(page.items[0]).toMatchObject({
      configId: "default",
      referenceId: "user-1",
      createdBy: "user-1",
      organizationId: null,
      organizationName: null,
      owner: { id: "user-1", name: "张三", email: null },
    });
  });

  it("组织 Key 缺少 metadata.createdBy：owner=null 且不查用户表", async () => {
    queueSelect(
      [
        pluginRow({
          id: "orphan-key",
          configId: "organization",
          referenceId: "org-2",
          metadata: JSON.stringify({ createdVia: "api" }),
        }),
      ],
      [],
      [],
    );

    const page = await pageApiKeysForAdmin(DEFAULT_QUERY);

    expect(page.items[0]).toMatchObject({
      id: "orphan-key",
      createdBy: null,
      organizationId: "org-2",
      organizationName: null,
      owner: null,
    });
    // 两次扫描查询 + 仅组织名查询（无 ownerIds 时不查 users）
    expect(selectMock).toHaveBeenCalledTimes(3);
  });

  it("legacy 行：用户级、createdBy=null、归属人为 userId", async () => {
    queueSelect([], [legacyRow], [{ id: "user-9", name: "存量用户", email: "old@example.com" }]);

    const page = await pageApiKeysForAdmin(DEFAULT_QUERY);

    expect(page.items[0]).toMatchObject({
      id: "key-legacy",
      configId: "default",
      referenceId: "user-9",
      createdBy: null,
      organizationId: null,
      organizationName: null,
      owner: { id: "user-9", name: "存量用户", email: "old@example.com" },
    });
  });

  it("按创建时间倒序、页码切片，total 为过滤后总数", async () => {
    queueSelect(
      [
        pluginRow({ id: "p-new", createdAt: new Date("2026-10-01") }),
        pluginRow({ id: "p-old", createdAt: new Date("2026-07-01") }),
      ],
      [{ ...legacyRow, createdAt: new Date("2026-06-01") }],
      [
        { id: "user-1", name: "A", email: null },
        { id: "user-9", name: "B", email: null },
      ],
    );

    const page = await pageApiKeysForAdmin({ page: 2, pageSize: 2, search: null });

    expect(page.total).toBe(3);
    expect(page.items.map((row) => row.id)).toEqual(["key-legacy"]);
  });

  it("搜索命中组织名，未命中返回空集", async () => {
    queueSelect(
      [
        pluginRow({
          id: "org-key",
          configId: "organization",
          referenceId: "org-1",
          metadata: JSON.stringify({ createdBy: "user-2" }),
        }),
        pluginRow({ id: "user-key", referenceId: "user-1" }),
      ],
      [],
      [
        { id: "user-2", name: "签发人", email: "creator@example.com" },
        { id: "user-1", name: "张三", email: "zhangsan@example.com" },
      ],
      [{ id: "org-1", name: "华东研发中心" }],
    );

    const hit = await pageApiKeysForAdmin({ page: 1, pageSize: 20, search: "华东" });
    expect(hit.items.map((row) => row.id)).toEqual(["org-key"]);

    queueSelect([], [], []);
    const miss = await pageApiKeysForAdmin({ page: 1, pageSize: 20, search: "不存在" });
    expect(miss).toEqual({ items: [], total: 0, capped: false });
  });

  it("setApiKeyCreatedBy：行不存在/已是同一签发人 → false；否则合并 metadata 后更新", async () => {
    queueSelect([]);
    expect(await setApiKeyCreatedBy("p1", "user-1")).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();

    queueSelect([{ metadata: JSON.stringify({ createdBy: "user-1" }) }]);
    expect(await setApiKeyCreatedBy("p1", "user-1")).toBe(false);

    queueSelect([{ metadata: JSON.stringify({ createdBy: "user-2", createdVia: "manual" }) }]);
    expect(await setApiKeyCreatedBy("p1", "user-3")).toBe(true);
    expect(updateMock).toHaveBeenCalledTimes(1);

    queueSelect([{ metadata: "not-json" }]);
    expect(await setApiKeyCreatedBy("p1", "user-4")).toBe(true);
  });

  it("安全红线：返回结构不含 keyHash / 明文 key", async () => {
    queueSelect([pluginRow()], [], [{ id: "user-1", name: "A", email: null }]);

    const page = await pageApiKeysForAdmin(DEFAULT_QUERY);
    const serialized = JSON.stringify(page.items);

    expect(serialized).not.toContain("hashed-key-should-not-leak");
    expect(page.items[0]).not.toHaveProperty("keyHash");
    expect(page.items[0]).not.toHaveProperty("key");
  });
});
