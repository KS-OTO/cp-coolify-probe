/**
 * OAuth 角色规则数据访问层测试（契约 v2.2 §2.4，D1-01~06）。
 *
 * - listByProvider：按 provider 返回 DTO（access/mapped_role 正确）
 * - upsertRule：存在则更新、不存在则插入；UNIQUE(provider_id, external_role) 冲突抛错
 * - deleteRule：按 id 删除
 * - findRule：登录热路径查询（无规则返回 null）
 * - aggregateDiscoveredRoles：sync 用（external_role_provider=该源 的去重聚合）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── db mock（链式） ────────────────────────────────
const selectMock = mock();
const selectDistinctMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    selectDistinct: selectDistinctMock,
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
    $count: mock(),
  },
}));

// select 链：select().from().where() —— where 终端可被 await（Promise）或链式（orderBy/limit）
const fromMock = mock();
const whereMock = mock();
const orderByMock = mock(async () => []);
const limitMock = mock(async () => []);
selectMock.mockReturnValue({ from: fromMock });
fromMock.mockReturnValue({ where: whereMock });
// 默认：where 返回链式对象（orderBy/limit）
whereMock.mockReturnValue({ orderBy: orderByMock, limit: limitMock });

// 规则行 fixture
function ruleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    providerId: "casdoor",
    externalRole: "role-app-normal-user",
    access: "allowed",
    mappedRole: "normal-user",
    note: null,
    createdAt: new Date("2026-08-12T00:00:00Z"),
    updatedAt: new Date("2026-08-12T00:00:00Z"),
    ...overrides,
  };
}

// insert 链（nanoid mock：避免真实随机）
mock.module("nanoid", () => ({ nanoid: () => "test-nanoid-21" }));

beforeEach(() => {
  selectMock.mockClear();
  insertMock.mockClear();
  updateMock.mockClear();
  deleteMock.mockClear();
  orderByMock.mockClear();
  limitMock.mockClear();
  whereMock.mockClear();
  orderByMock.mockResolvedValue([]);
  limitMock.mockResolvedValue([]);
});

describe("D1-02 listByProvider", () => {
  it("按 provider 返回 DTO 列表（createdAt 序列化保留 Date）", async () => {
    orderByMock.mockResolvedValue([
      ruleRow(),
      ruleRow({ id: "r2", externalRole: "role-app-paid-user", access: "denied" }),
    ]);
    const { listByProvider } = await import("./oauth-role-rules");
    const out = await listByProvider("casdoor");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      id: "r1",
      providerId: "casdoor",
      externalRole: "role-app-normal-user",
      access: "allowed",
      mappedRole: "normal-user",
    });
    expect(out[1].access).toBe("denied");
    // where 条件包含 providerId
    expect(whereMock).toHaveBeenCalled();
  });
});

describe("D1-01/D1-03 upsertRule", () => {
  it("不存在 → 插入（nanoid id + note；OCR-M1 原子 onConflictDoUpdate）", async () => {
    const { upsertRule: upsert } = await import("./oauth-role-rules");
    const inserted = [ruleRow()];
    // insert().values().onConflictDoUpdate().returning()
    const returningMock = mock(async () => inserted);
    const ocMock = mock(() => ({ returning: returningMock }));
    const valuesMock = mock(() => ({ onConflictDoUpdate: ocMock }));
    insertMock.mockReturnValue({ values: valuesMock });
    const out = await upsert({
      providerId: "casdoor",
      externalRole: "role-app-normal-user",
      access: "allowed",
      mappedRole: "normal-user",
      note: "x",
    });
    expect(out).toMatchObject({ id: "r1", access: "allowed", mappedRole: "normal-user" });
    expect(valuesMock).toHaveBeenCalled();
    // 原子 upsert：无 select 预查（TOCTOU 消除）
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("已存在 → onConflictDoUpdate 分支更新（access/mappedRole/note 变更，id 不变）", async () => {
    const { upsertRule: upsert } = await import("./oauth-role-rules");
    const returningMock = mock(async () => [ruleRow({ access: "denied", mappedRole: "paid-user" })]);
    const ocMock = mock(() => ({ returning: returningMock }));
    const valuesMock = mock(() => ({ onConflictDoUpdate: ocMock }));
    insertMock.mockReturnValue({ values: valuesMock });
    const out = await upsert({
      providerId: "casdoor",
      externalRole: "role-app-normal-user",
      access: "denied",
      mappedRole: "paid-user",
    });
    expect(out.access).toBe("denied");
    expect(out.mappedRole).toBe("paid-user");
    expect(ocMock).toHaveBeenCalled();
  });
});

describe("D1-04 deleteRule", () => {
  it("按 id 删除并返回生效条数（OCR-M1：0=目标不存在 → NOT_FOUND）", async () => {
    const { deleteRule } = await import("./oauth-role-rules");
    const returningMock = mock(async () => [{ id: "r1" }]);
    const whereFn = mock(() => ({ returning: returningMock }));
    deleteMock.mockReturnValue({ where: whereFn });
    const affected = await deleteRule("r1");
    expect(affected).toBe(1);
    expect(deleteMock).toHaveBeenCalled();
  });

  it("目标不存在返回 0", async () => {
    const { deleteRule } = await import("./oauth-role-rules");
    const returningMock = mock(async () => []);
    const whereFn = mock(() => ({ returning: returningMock }));
    deleteMock.mockReturnValue({ where: whereFn });
    await expect(deleteRule("ghost")).resolves.toBe(0);
  });
});

describe("D1-05 findRule", () => {
  it("命中返回 { access, mappedRole }", async () => {
    const { findRule } = await import("./oauth-role-rules");
    whereMock.mockReturnValueOnce({ limit: limitMock });
    limitMock.mockResolvedValueOnce([ruleRow()]);
    const out = await findRule("casdoor", "role-app-normal-user");
    expect(out).toMatchObject({ access: "allowed", mappedRole: "normal-user" });
  });

  it("未命中返回 null", async () => {
    const { findRule } = await import("./oauth-role-rules");
    whereMock.mockReturnValueOnce({ limit: limitMock });
    limitMock.mockResolvedValueOnce([]);
    const out = await findRule("casdoor", "ghost-role");
    expect(out).toBeNull();
  });
});

describe("D1-06 aggregateDiscoveredRoles", () => {
  it("仅聚合 external_role_provider=该源 的去重外部角色（SQL 层去重/过滤，OCR-M1）", async () => {
    const { aggregateDiscoveredRoles } = await import("./oauth-role-rules");
    // selectDistinct().from().where() 链（where 终端可 await）
    const distWhere = mock(async () => [
      { externalRole: "role-app-normal-user" },
      { externalRole: "role-app-paid-user" },
    ]);
    const distFrom = mock(() => ({ where: distWhere }));
    selectDistinctMock.mockReturnValueOnce({ from: distFrom });
    const out = await aggregateDiscoveredRoles("casdoor");
    expect(out).toEqual(["role-app-normal-user", "role-app-paid-user"]);
    expect(distWhere).toHaveBeenCalled();
  });
});
