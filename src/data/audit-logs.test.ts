/**
 * 审计日志数据访问层测试
 *
 * - listLoginLogs：分页参数（page/pageSize → limit/offset）、userId 筛选、$count 返回 total
 * - listOperationLogs：与 listLoginLogs 行为一致，作用于 operation_logs 表
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为（参数传递、返回结构）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { loginLogs, operationLogs } from "@/db/schema/audit-logs";

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const countMock = mock();
const insertMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: mock(),
    delete: mock(),
    $count: countMock,
  },
}));

// insert 链：insert().values()（写入型查询无 returning，values 直接返回 Promise）
const insertValuesMock = mock(async () => undefined);
insertMock.mockReturnValue({ values: insertValuesMock });

// select 链：select().from().where().orderBy().limit().offset()
const fromMock = mock();
const whereMock = mock();
const orderByMock = mock();
const limitMock = mock();
const offsetMock = mock(async () => []);

selectMock.mockReturnValue({ from: fromMock });
fromMock.mockReturnValue({ where: whereMock });
whereMock.mockReturnValue({ orderBy: orderByMock });
orderByMock.mockReturnValue({ limit: limitMock });
limitMock.mockReturnValue({ offset: offsetMock });

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const { insertLoginLog, insertOperationLog, recordAuditEvent, normalizeAuditAction, listLoginLogs, listOperationLogs } =
  await import("./audit-logs");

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
  countMock.mockClear();
  insertMock.mockClear();
  insertValuesMock.mockClear();
  fromMock.mockClear();
  whereMock.mockClear();
  orderByMock.mockClear();
  limitMock.mockClear();
  offsetMock.mockClear();
  // 重新接线并恢复默认实现
  selectMock.mockReturnValue({ from: fromMock });
  fromMock.mockReturnValue({ where: whereMock });
  whereMock.mockReturnValue({ orderBy: orderByMock });
  orderByMock.mockReturnValue({ limit: limitMock });
  limitMock.mockReturnValue({ offset: offsetMock });
  offsetMock.mockResolvedValue([]);
  countMock.mockResolvedValue(0);
  insertMock.mockReturnValue({ values: insertValuesMock });
  insertValuesMock.mockResolvedValue(undefined);
});

describe("审计日志数据访问层 (src/data/audit-logs.ts)", () => {
  describe("listLoginLogs", () => {
    it("将 page/pageSize 映射为 limit/offset 并返回 items 与 total", async () => {
      const items = [{ id: "log-1", email: "a@b.c" }];
      offsetMock.mockResolvedValue(items);
      countMock.mockResolvedValue(42);

      const result = await listLoginLogs({ page: 2, pageSize: 10, userId: undefined });

      expect(fromMock).toHaveBeenCalledWith(loginLogs);
      expect(limitMock).toHaveBeenCalledWith(10);
      expect(offsetMock).toHaveBeenCalledWith(10); // (2-1) * 10
      expect(result).toEqual({ items, total: 42 });
    });

    it("传入 userId 时对 userId 列生成等值筛选，且 $count 使用同一条件", async () => {
      const userId = "user-001";

      await listLoginLogs({ page: 1, pageSize: 10, userId });

      expect(whereMock).toHaveBeenCalledTimes(1);
      const whereArg = whereMock.mock.calls[0]?.[0];
      expect(whereArg).toBeDefined();
      expect(extractSqlParams(whereArg)).toEqual([userId]);
      expect(countMock).toHaveBeenCalledWith(loginLogs, whereArg);
    });

    it("未传 userId 时不生成筛选条件", async () => {
      await listLoginLogs({ page: 1, pageSize: 10, userId: undefined });

      expect(whereMock).toHaveBeenCalledWith(undefined);
      expect(countMock).toHaveBeenCalledWith(loginLogs, undefined);
    });
  });

  describe("listOperationLogs", () => {
    it("将 page/pageSize 映射为 limit/offset 并返回 items 与 total", async () => {
      const items = [{ id: "op-1" }];
      offsetMock.mockResolvedValue(items);
      countMock.mockResolvedValue(7);

      const result = await listOperationLogs({ page: 3, pageSize: 20, userId: undefined });

      expect(fromMock).toHaveBeenCalledWith(operationLogs);
      expect(limitMock).toHaveBeenCalledWith(20);
      expect(offsetMock).toHaveBeenCalledWith(40); // (3-1) * 20
      expect(result).toEqual({ items, total: 7 });
    });

    it("传入 userId 时对 userId 列生成等值筛选，且 $count 使用同一条件", async () => {
      const userId = "user-002";

      await listOperationLogs({ page: 1, pageSize: 10, userId });

      const whereArg = whereMock.mock.calls[0]?.[0];
      expect(whereArg).toBeDefined();
      expect(extractSqlParams(whereArg)).toEqual([userId]);
      expect(countMock).toHaveBeenCalledWith(operationLogs, whereArg);
    });
  });

  describe("insertLoginLog（只写，不可修改）", () => {
    it("生成 21 位 NanoID，可空字段缺省映射为 null", async () => {
      await insertLoginLog({
        userId: undefined,
        email: undefined,
        ip: undefined,
        userAgent: undefined,
        result: "success",
        failReason: undefined,
      });

      expect(insertMock).toHaveBeenCalledWith(loginLogs);
      const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(values.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
      expect(values.userId).toBeNull();
      expect(values.email).toBeNull();
      expect(values.ip).toBeNull();
      expect(values.userAgent).toBeNull();
      expect(values.result).toBe("success");
      expect(values.failReason).toBeNull();
      expect(values.requestId).toBeNull();
      expect(values.source).toBe("legacy");
      expect(values.createdAt).toBeInstanceOf(Date);
    });

    it("传入字段原样落库（失败原因 / requestId / source 透传）", async () => {
      await insertLoginLog({
        userId: "u1",
        email: "a@b.c",
        ip: "1.2.3.4",
        userAgent: "Mozilla/5.0",
        result: "fail",
        failReason: "密码错误",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        source: "auth-hook",
      });

      const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(values).toMatchObject({
        userId: "u1",
        email: "a@b.c",
        ip: "1.2.3.4",
        userAgent: "Mozilla/5.0",
        result: "fail",
        failReason: "密码错误",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        source: "auth-hook",
      });
    });
  });

  describe("insertOperationLog（只写，不可修改）", () => {
    it("生成 21 位 NanoID，可空字段缺省映射为 null", async () => {
      await insertOperationLog({
        userId: undefined,
        userName: undefined,
        operationType: "CREATE",
        targetResource: undefined,
        targetId: undefined,
        summary: undefined,
        ip: undefined,
      });

      expect(insertMock).toHaveBeenCalledWith(operationLogs);
      const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(values.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
      expect(values.userId).toBeNull();
      expect(values.userName).toBeNull();
      expect(values.operationType).toBe("CREATE");
      expect(values.targetResource).toBeNull();
      expect(values.targetId).toBeNull();
      expect(values.summary).toBeNull();
      expect(values.ip).toBeNull();
      expect(values.requestId).toBeNull();
      expect(values.actorRole).toBeNull();
      expect(values.status).toBe("success");
      expect(values.errorCode).toBeNull();
      expect(values.metadata).toBeNull();
      expect(values.source).toBe("legacy");
      expect(values.createdAt).toBeInstanceOf(Date);
    });

    it("传入字段原样落库（审计字段透传）", async () => {
      await insertOperationLog({
        userId: "u2",
        userName: "Alice",
        operationType: "DELETE",
        targetResource: "users",
        targetId: "u9",
        summary: "删除用户",
        ip: "10.0.0.1",
      });

      const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(values).toMatchObject({
        userId: "u2",
        userName: "Alice",
        operationType: "DELETE",
        targetResource: "users",
        targetId: "u9",
        summary: "删除用户",
        ip: "10.0.0.1",
      });
    });
  });

  describe("recordAuditEvent（单一写入器）", () => {
    it("写合规词表：动作归一 + resource 前缀推导 + status/source/requestId/元信息透传", async () => {
      await recordAuditEvent({
        action: "user.update",
        userId: "u1",
        userName: "Alice",
        actorRole: "admin",
        targetId: "u1",
        summary: "更新资料",
        ip: "10.0.0.2",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        metadata: { channel: "console" },
        source: "auth-hook",
      });

      expect(insertMock).toHaveBeenCalledWith(operationLogs);
      expect(insertValuesMock.mock.calls[0]?.[0]).toMatchObject({
        userId: "u1",
        userName: "Alice",
        operationType: "user.update",
        targetResource: "user",
        targetId: "u1",
        summary: "更新资料",
        ip: "10.0.0.2",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        actorRole: "admin",
        status: "success",
        errorCode: null,
        metadata: { channel: "console" },
        source: "auth-hook",
      });
    });

    it("历史 CRUD 动词 + 资源 → 折叠为 `resource.action`（兼容旧调用方）", async () => {
      await recordAuditEvent({ action: "CREATE", resource: "users" });
      expect(insertValuesMock.mock.calls[0]?.[0]).toMatchObject({
        operationType: "users.create",
        targetResource: "users",
      });
    });

    it("失败事件：status=error + errorCode 落库", async () => {
      await recordAuditEvent({
        action: "users.delete",
        resource: "users",
        status: "error",
        errorCode: "FORBIDDEN",
        source: "orpc",
      });
      expect(insertValuesMock.mock.calls[0]?.[0]).toMatchObject({
        operationType: "users.delete",
        status: "error",
        errorCode: "FORBIDDEN",
        source: "orpc",
      });
    });

    it("落库失败 → 计数 +1 且不抛出（审计旁路不阻断业务）", async () => {
      const { getAuditWriteFailureCount, resetAuditWriteFailureCount } = await import("./audit-logs");
      resetAuditWriteFailureCount();
      insertValuesMock.mockRejectedValueOnce(new Error("db down"));
      const original = console.error;
      console.error = mock(() => {}) as never;
      try {
        await expect(recordAuditEvent({ action: "user.update" })).resolves.toBeUndefined();
        expect(getAuditWriteFailureCount()).toBe(1);
      } finally {
        console.error = original;
      }
    });
  });

  describe("normalizeAuditAction（词表归一）", () => {
    it("合规词表原样返回；旧动词按资源折叠；异常值落 legacy.unknown", () => {
      expect(normalizeAuditAction("user.change-password")).toBe("user.change-password");
      expect(normalizeAuditAction("DELETE", "roles")).toBe("roles.delete");
      expect(normalizeAuditAction("HACKED")).toBe("legacy.unknown");
      expect(normalizeAuditAction("")).toBe("legacy.unknown");
    });

    it("超长动作截断至 64 字符", () => {
      const long = `a.${"b".repeat(80)}`;
      expect(normalizeAuditAction(long).length).toBe(64);
    });
  });
});

describe("审计写入失败计数（A-63 可观测性）", () => {
  it("observeAuditWriteFailure 计数 +1 并输出告警日志", async () => {
    const { observeAuditWriteFailure, getAuditWriteFailureCount, resetAuditWriteFailureCount } =
      await import("./audit-logs");
    resetAuditWriteFailureCount();
    const errorSpy = mock(() => {});
    const original = console.error;
    console.error = errorSpy as never;
    try {
      observeAuditWriteFailure("login-log", new Error("db down"));
      expect(getAuditWriteFailureCount()).toBe(1);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      observeAuditWriteFailure("operation-log", new Error("db down"));
      expect(getAuditWriteFailureCount()).toBe(2);
    } finally {
      console.error = original;
    }
  });

  it("resetAuditWriteFailureCount 归零（仅测试辅助）", async () => {
    const { getAuditWriteFailureCount, resetAuditWriteFailureCount } = await import("./audit-logs");
    resetAuditWriteFailureCount();
    expect(getAuditWriteFailureCount()).toBe(0);
  });
});
