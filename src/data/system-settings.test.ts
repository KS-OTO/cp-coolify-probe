/**
 * 系统参数数据访问层测试（system_settings 键值表，契约 §12.1）
 *
 * - getAllSettings：读取全部键值平铺
 * - updateSettings：upsert（存在更新/不存在插入），忽略空键，记录 updatedBy
 * - getSetting：单键读取，不存在返回 null
 *
 * @remarks
 * 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

const insertMock = mock();
const selectMock = mock();
const onConflictDoUpdateMock = mock();
const insertReturningMock = mock(async () => [{ key: "k" }]);
const valuesMock = mock();

// db 对象在工厂外定义：事务回调需引用 db 自身（工厂闭包内无法自引用）
const dbMock = {
  select: selectMock,
  insert: insertMock,
  update: mock(),
  delete: mock(),
  $count: mock(),
  // L3：事务透传——updateSettings 在事务内执行，回调用 db 自身（链 mock 复用）
  transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(dbMock),
};
mock.module("@/db", () => ({ db: dbMock }));

// insert 链：insert(table).values(obj).onConflictDoUpdate().returning()
insertMock.mockReturnValue({ values: valuesMock });
valuesMock.mockReturnValue({ onConflictDoUpdate: onConflictDoUpdateMock });
onConflictDoUpdateMock.mockReturnValue({ returning: insertReturningMock });

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const { getAllSettings, updateSettings, getSetting } = await import("./system-settings");

describe("系统参数数据访问层", () => {
  beforeEach(() => {
    insertMock.mockClear();
    selectMock.mockClear();
    onConflictDoUpdateMock.mockClear();
    insertReturningMock.mockClear();
    valuesMock.mockClear();
    insertReturningMock.mockResolvedValue([{ key: "k" }]);
  });

  describe("getAllSettings", () => {
    it("读取全部键值并平铺为 Record", async () => {
      // getAllSettings 链：select().from()（无 where/limit）
      const fromMock = mock(async () => [
        { key: "site.name", value: "OTB" },
        { key: "security.2fa", value: "true" },
      ]);
      selectMock.mockReturnValue({ from: fromMock });

      const result = await getAllSettings();
      expect(result).toEqual({ "site.name": "OTB", "security.2fa": "true" });
    });

    it("无参数时返回空对象", async () => {
      const fromMock = mock(async () => []);
      selectMock.mockReturnValue({ from: fromMock });

      const result = await getAllSettings();
      expect(result).toEqual({});
    });
  });

  describe("updateSettings", () => {
    it("遍历写入键值，存在则冲突更新（upsert）", async () => {
      const result = await updateSettings({ a: "1", b: "2" }, "admin-1");
      expect(result).toBe(2);
      expect(onConflictDoUpdateMock).toHaveBeenCalledTimes(2);
      expect(valuesMock).toHaveBeenCalledTimes(2);
      const firstValues = valuesMock.mock.calls[0]?.[0];
      expect(firstValues).toMatchObject({ key: "a", value: "1", updatedBy: "admin-1" });
      // onConflictDoUpdate 目标为 key 唯一索引
      const conflictArg = onConflictDoUpdateMock.mock.calls[0]?.[0];
      expect(conflictArg?.target).toBeDefined();
    });

    it("忽略空键并返回有效写入条数", async () => {
      const result = await updateSettings({ " ": "x", valid: "y" });
      expect(result).toBe(1);
      expect(valuesMock).toHaveBeenCalledTimes(1);
      const callArg = valuesMock.mock.calls[0]?.[0];
      expect(callArg?.key).toBe("valid");
    });
  });

  describe("getSetting", () => {
    it("按键读取，存在返回 value", async () => {
      // getSetting 链：select().from().where().limit()
      const limitMock = mock(async () => [{ value: "OTB" }]);
      const whereMock = mock(() => ({ limit: limitMock }));
      const fromMock = mock(() => ({ where: whereMock }));
      selectMock.mockReturnValue({ from: fromMock });

      const result = await getSetting("site.name");
      expect(result).toBe("OTB");
      expect(whereMock).toHaveBeenCalledTimes(1);
      expect(limitMock).toHaveBeenCalledWith(1);
    });

    it("不存在返回 null", async () => {
      const limitMock = mock(async () => []);
      const whereMock = mock(() => ({ limit: limitMock }));
      const fromMock = mock(() => ({ where: whereMock }));
      selectMock.mockReturnValue({ from: fromMock });

      const result = await getSetting("missing.key");
      expect(result).toBeNull();
    });
  });
});
