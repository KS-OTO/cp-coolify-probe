/**
 * 角色数据访问层测试
 *
 * - createRole：生成 NanoID，permissions 缺省时为空数组
 * - getRoleById：不存在时返回 null
 * - updateRole / deleteRole：按 id 定位
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为（参数传递、返回结构）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { roles } from "@/db/schema/roles";

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();
const transactionMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
    $count: mock(),
    transaction: transactionMock,
  },
}));

// tx mock（deleteRoleGuarded：select().from().where().for() / $count / delete().where()）
const txSelect = mock();
const txDelete = mock();
const txObject = { select: txSelect, delete: txDelete, $count: mock() };
const txFor = mock(async () => []);
const txWhere = mock();
const txFrom = mock();
txSelect.mockReturnValue({ from: txFrom });
txFrom.mockReturnValue({ where: txWhere });
txWhere.mockReturnValue({ for: txFor });
const txDeleteWhere = mock();
txDelete.mockReturnValue({ where: txDeleteWhere });
transactionMock.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txObject));

// select 链：select().from() 之后可能是 where().limit() 或直接 orderBy() 终端
const fromMock = mock();
const whereMock = mock();
const orderByMock = mock(async () => []);
const limitMock = mock(async () => []);
selectMock.mockReturnValue({ from: fromMock });
fromMock.mockReturnValue({ where: whereMock, orderBy: orderByMock });
whereMock.mockReturnValue({ orderBy: orderByMock, limit: limitMock });

// insert 链：insert().values().returning()
const valuesMock = mock();
const returningMock = mock(async () => []);
let capturedValues: Record<string, unknown> = {};
valuesMock.mockImplementation((values: Record<string, unknown>) => {
  capturedValues = values;
  return { returning: returningMock };
});
insertMock.mockReturnValue({ values: valuesMock });

// update 链：update().set().where().returning()
const setMock = mock();
const updateWhereMock = mock();
const updateReturningMock = mock(async () => []);
setMock.mockReturnValue({ where: updateWhereMock });
updateWhereMock.mockReturnValue({ returning: updateReturningMock });
updateMock.mockReturnValue({ set: setMock });

// delete 链：delete().where()
const deleteWhereMock = mock(async () => undefined);
deleteMock.mockReturnValue({ where: deleteWhereMock });

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const { listRoles, pageRoles, getRoleById, getRoleByName, createRole, updateRole, deleteRoleGuarded } =
  await import("./roles");

/** 从 drizzle SQL 对象中提取绑定参数值（用于断言筛选条件） */
function extractSqlParams(value: unknown): unknown[] {
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (node === null) return;
    // drizzle 可能将参数作为裸字符串/布尔/数字块放入 queryChunks
    if (typeof node === "string" || typeof node === "boolean" || typeof node === "number") {
      params.push(node);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node as { queryChunks?: unknown; value?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (
      obj.value !== undefined &&
      !Array.isArray(obj.value) &&
      ["string", "boolean", "number"].includes(typeof obj.value)
    ) {
      params.push(obj.value);
    }
  };
  walk(value);
  return params;
}

beforeEach(() => {
  selectMock.mockClear();
  insertMock.mockClear();
  updateMock.mockClear();
  deleteMock.mockClear();
  transactionMock.mockClear();
  txSelect.mockClear();
  txDelete.mockClear();
  txFor.mockClear();
  txWhere.mockClear();
  txFrom.mockClear();
  txDeleteWhere.mockClear();
  (txObject.$count as ReturnType<typeof mock>).mockClear();
  // tx 默认实现（select 链终端 resolve []；事务回调直接执行）
  txFor.mockResolvedValue([]);
  transactionMock.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txObject));
  fromMock.mockClear();
  whereMock.mockClear();
  orderByMock.mockClear();
  limitMock.mockClear();
  valuesMock.mockClear();
  returningMock.mockClear();
  setMock.mockClear();
  updateWhereMock.mockClear();
  updateReturningMock.mockClear();
  deleteWhereMock.mockClear();
  capturedValues = {};
  // 恢复默认实现（orderBy 与 limit 均为各自链的终端）
  selectMock.mockReturnValue({ from: fromMock });
  fromMock.mockReturnValue({ where: whereMock, orderBy: orderByMock });
  whereMock.mockReturnValue({ orderBy: orderByMock, limit: limitMock });
  orderByMock.mockResolvedValue([]);
  limitMock.mockResolvedValue([]);
  valuesMock.mockImplementation((values: Record<string, unknown>) => {
    capturedValues = values;
    return { returning: returningMock };
  });
  insertMock.mockReturnValue({ values: valuesMock });
  setMock.mockReturnValue({ where: updateWhereMock });
  updateWhereMock.mockReturnValue({ returning: updateReturningMock });
  updateMock.mockReturnValue({ set: setMock });
  returningMock.mockResolvedValue([]);
  updateReturningMock.mockResolvedValue([]);
  deleteWhereMock.mockResolvedValue(undefined);
});

/** 构造一个完整的角色行 */
function makeRole(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "role-1",
    name: "运营",
    description: null,
    permissions: ["users:read"],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("角色数据访问层 (src/data/roles.ts)", () => {
  describe("createRole", () => {
    it("生成 NanoID，permissions 缺省时为空数组", async () => {
      returningMock.mockImplementation(async () => [capturedValues]);

      const result = await createRole({
        name: "审计员",
        description: undefined,
        permissions: undefined,
      });

      expect(capturedValues.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
      expect(capturedValues.name).toBe("审计员");
      expect(capturedValues.description).toBeNull();
      expect(capturedValues.permissions).toEqual([]);
      expect(capturedValues.createdAt).toBeInstanceOf(Date);
      expect(capturedValues.updatedAt).toBeInstanceOf(Date);
      expect(insertMock).toHaveBeenCalledWith(roles);
      expect(result).toBe(capturedValues);
    });

    it("传入 permissions 时原样写入", async () => {
      returningMock.mockImplementation(async () => [capturedValues]);

      await createRole({
        name: "运营",
        description: "日常运营",
        permissions: ["users:read", "users:write"],
      });

      expect(capturedValues.description).toBe("日常运营");
      expect(capturedValues.permissions).toEqual(["users:read", "users:write"]);
    });
  });

  describe("getRoleById", () => {
    it("存在时返回角色行", async () => {
      limitMock.mockResolvedValue([makeRole({ id: "role-1", name: "运营" })]);

      const result = await getRoleById("role-1");

      expect(limitMock).toHaveBeenCalledWith(1);
      expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual(["role-1"]);
      expect(result).toMatchObject({ id: "role-1", name: "运营" });
    });

    it("不存在时返回 null", async () => {
      limitMock.mockResolvedValue([]);

      const result = await getRoleById("missing");

      expect(result).toBeNull();
    });
  });

  describe("getRoleByName", () => {
    it("存在时返回角色行（按名称精确匹配）", async () => {
      limitMock.mockResolvedValue([makeRole({ id: "role-2", name: "审计" })]);

      const result = await getRoleByName("审计");

      expect(limitMock).toHaveBeenCalledWith(1);
      expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual(["审计"]);
      expect(result).toMatchObject({ id: "role-2", name: "审计" });
    });

    it("不存在时返回 null", async () => {
      limitMock.mockResolvedValue([]);

      const result = await getRoleByName("missing");

      expect(result).toBeNull();
    });
  });

  describe("listRoles", () => {
    it("按 createdAt 排序返回全部角色", async () => {
      const rows = [makeRole({ id: "role-1" }), makeRole({ id: "role-2" })];
      orderByMock.mockResolvedValue(rows);

      const result = await listRoles();

      expect(fromMock).toHaveBeenCalledWith(roles);
      expect(orderByMock).toHaveBeenCalledWith(roles.createdAt);
      expect(whereMock).not.toHaveBeenCalled();
      expect(result).toEqual(rows);
    });
  });

  describe("updateRole", () => {
    it("更新字段并附带 updatedAt，按 id 定位", async () => {
      const updated = makeRole({ id: "role-1", name: "新名" });
      updateReturningMock.mockResolvedValue([updated]);

      const result = await updateRole("role-1", {
        name: "新名",
        description: undefined,
        permissions: ["users:read"],
      });

      const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(setArg).toMatchObject({ name: "新名", permissions: ["users:read"] });
      expect(setArg?.updatedAt).toBeInstanceOf(Date);
      expect(updateMock).toHaveBeenCalledWith(roles);
      expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual(["role-1"]);
      expect(result).toBe(updated);
    });

    it("更新不存在的角色时抛出异常", async () => {
      updateReturningMock.mockResolvedValue([]);

      await expect(
        updateRole("missing", { name: "新名", description: undefined, permissions: undefined }),
      ).rejects.toThrow("Role not found");
    });
  });

  describe("deleteRoleGuarded（OCR-B1：事务内占用检查 + 删除）", () => {
    it("无引用 → 事务内删除并返回 ok", async () => {
      // 目标行命中；三处引用计数均为 0
      txFor.mockResolvedValueOnce([{ id: "role-1", name: "编辑" }]);
      (txObject.$count as ReturnType<typeof mock>).mockResolvedValue(0);

      const result = await deleteRoleGuarded("role-1");

      expect(result).toEqual({ ok: true });
      expect(txDelete).toHaveBeenCalledWith(roles);
      expect(txDeleteWhere).toHaveBeenCalledTimes(1);
    });

    it("目标不存在 → NOT_FOUND，不删除", async () => {
      txFor.mockResolvedValueOnce([]);

      const result = await deleteRoleGuarded("ghost");

      expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
      expect(txDelete).not.toHaveBeenCalled();
    });

    it("存在引用（用户占用）→ IN_USE 且不删除", async () => {
      txFor.mockResolvedValueOnce([{ id: "role-1", name: "编辑" }]);
      const countMock = txObject.$count as ReturnType<typeof mock>;
      countMock.mockResolvedValueOnce(2).mockResolvedValueOnce(0).mockResolvedValueOnce(0);

      const result = await deleteRoleGuarded("role-1");

      expect(result).toEqual({ ok: false, code: "IN_USE", detail: "被用户占用" });
      expect(txDelete).not.toHaveBeenCalled();
    });
  });

  describe("pageRoles（管理台服务端分页）", () => {
    it("返回当前页与总数，并按 page/pageSize 计算 limit/offset", async () => {
      const rows = [{ id: "role-1", name: "编辑" }];
      const offsetMock = mock(async () => rows);
      const pageLimit = mock(() => ({ offset: offsetMock }));
      selectMock.mockReturnValueOnce({ from: () => Promise.resolve([{ value: 5 }]) });
      selectMock.mockReturnValueOnce({ from: () => ({ orderBy: () => ({ limit: pageLimit }) }) });

      const page = await pageRoles({ page: 2, pageSize: 2 });

      expect(page).toEqual({ items: rows, total: 5 });
      expect(pageLimit).toHaveBeenCalledWith(2);
      expect(offsetMock).toHaveBeenCalledWith(2);
    });

    it("count 查询无行时总数回落 0", async () => {
      selectMock.mockReturnValueOnce({ from: () => Promise.resolve([]) });
      selectMock.mockReturnValueOnce({
        from: () => ({ orderBy: () => ({ limit: () => ({ offset: async () => [] }) }) }),
      });

      const page = await pageRoles({ page: 1, pageSize: 20 });

      expect(page).toEqual({ items: [], total: 0 });
    });
  });
});
