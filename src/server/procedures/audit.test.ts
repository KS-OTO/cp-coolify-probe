/**
 * Audit oRPC Procedure 测试（契约 §7.2.5）
 *
 * - 认证：未登录 → 401；audit.view 为 Admin 专属（S1 收紧）→ user 角色 403
 * - loginLogs：分页映射 + 筛选条件 + 输出收敛（email/ip/userAgent 空值 → ""）
 * - operationLogs：operationType 异常值兜底 UPDATE
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── 依赖 mock ──────────────────────────────────────

const mockGetSession = mock(async () => ({ user: null }));
// W7：authenticateSession 以 returnHeaders:true 调用 getSession——适配层保持
// mockGetSession 的 payload 直返测试契约
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};

mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockWrappedGetSession } },
}));

const mockGetProfile = mock(async () => null);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
  forceLogoutUser: mock(async () => 0),
  listUserSessionsForAdmin: mock(async () => []),
}));

const { call } = await import("@orpc/server");
const { audit } = await import("./audit");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

const loginRow = {
  id: "log1",
  userId: "u1",
  email: "alice@example.com",
  ip: "127.0.0.1",
  userAgent: "bun-test",
  result: "success",
  failReason: null,
  createdAt: new Date(isoDate),
};

const operationRow = {
  id: "op1",
  userId: "u1",
  userName: "Alice",
  operationType: "CREATE",
  targetResource: "users",
  targetId: "u2",
  summary: null,
  ip: "127.0.0.1",
  requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
  actorRole: "admin",
  status: "success",
  errorCode: null,
  metadata: null,
  source: "orpc",
  createdAt: new Date(isoDate),
};

function sessionUser(role: string) {
  return { id: "u1", email: "alice@example.com", name: "Alice", role };
}

function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? { id: "u1", email: "alice@example.com", name: "Alice", role } : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

async function callProc(proc: unknown, input: unknown, role: string | null) {
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["audit", "loginLogs"],
  });
}

/** 构造 db 链：select().from().where().orderBy().limit().offset() + $count + selectDistinct */
function makeDbMock(items: unknown[], total: number) {
  const chain = {
    from: mock(() => chain),
    where: mock(() => chain),
    orderBy: mock(() => chain),
    limit: mock(() => chain),
    offset: mock(async () => items),
  };
  const selectMock = mock(() => chain);
  const countMock = mock(async () => total);
  // selectDistinct({...}).from(table) → 行数组
  const distinctRows = mock(async () => [] as Array<{ operationType: string }>);
  const selectDistinctMock = mock(() => ({ from: distinctRows }));
  mock.module("@/db", () => ({
    db: {
      select: selectMock,
      $count: countMock,
      selectDistinct: selectDistinctMock,
    },
  }));
  return { chain, selectMock, countMock, selectDistinctMock, distinctRows };
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
});

describe("audit.loginLogs", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(audit.loginLogs, {}, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧：audit.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    const { selectMock, countMock } = makeDbMock([], 0);

    await expect(callProc(audit.loginLogs, {}, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(selectMock).not.toHaveBeenCalled();
    expect(countMock).not.toHaveBeenCalled();
  });

  it("admin 可访问，分页映射与输出收敛", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const { chain } = makeDbMock([loginRow], 1);

    const out = await callProc(audit.loginLogs, { page: 2, pageSize: 50 }, "admin");
    expect(chain.limit).toHaveBeenCalledWith(50);
    expect(chain.offset).toHaveBeenCalledWith(50);
    expect(out).toMatchObject({ total: 1, page: 2, pageSize: 50 });
    expect(out.items[0]).toMatchObject({
      id: "log1",
      email: "alice@example.com",
      result: "success",
      failReason: null,
      createdAt: isoDate,
    });
  });

  it("筛选条件（result/ip/userId）传入 where", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const { chain } = makeDbMock([], 0);

    await callProc(audit.loginLogs, { result: "error", ip: "10.0.0.1", userId: "u9" }, "admin");
    expect(chain.where).toHaveBeenCalledTimes(1);
    expect(chain.where.mock.calls[0]?.[0]).toBeDefined();
  });

  it("result=error 输出 result=error；空值字段收敛为空串", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    makeDbMock([{ ...loginRow, email: null, ip: null, userAgent: null, result: "error" }], 1);

    const out = await callProc(audit.loginLogs, {}, "admin");
    expect(out.items[0]).toMatchObject({ email: "", ip: "", userAgent: "", result: "error" });
  });
});

describe("audit.operationLogs", () => {
  it("user → 403 FORBIDDEN（S1 收紧：audit.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    const { selectMock, countMock } = makeDbMock([], 0);

    await expect(callProc(audit.operationLogs, {}, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(selectMock).not.toHaveBeenCalled();
    expect(countMock).not.toHaveBeenCalled();
  });

  it("admin 可访问，筛选与输出正确（含 distinctTypes）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const { chain, distinctRows } = makeDbMock([operationRow], 1);
    distinctRows.mockResolvedValue([{ operationType: "user.update" }]);

    const out = await callProc(audit.operationLogs, { operationType: "CREATE", resource: "users" }, "admin");
    expect(chain.where).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(out.items[0]).toMatchObject({
      id: "op1",
      userName: "Alice",
      operationType: "CREATE",
      targetResource: "users",
      status: "success",
      source: "orpc",
      createdAt: isoDate,
    });
    // distinctTypes = 历史 CRUD 兜底 ∪ 库内实际词表（升序）
    expect(out.distinctTypes).toEqual(["CREATE", "DELETE", "LOGIN", "LOGOUT", "REVOKE", "UPDATE", "user.update"]);
  });

  it("新词表行原样透传（不因词表变化丢失历史/细粒度行）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    makeDbMock([{ ...operationRow, operationType: "user.update" }], 1);

    const out = await callProc(audit.operationLogs, {}, "admin");
    expect(out.items[0].operationType).toBe("user.update");
  });

  it("失败行透传 status=error 与 errorCode", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    makeDbMock([{ ...operationRow, status: "error", errorCode: "FORBIDDEN", metadata: { path: "/users" } }], 1);

    const out = await callProc(audit.operationLogs, {}, "admin");
    expect(out.items[0]).toMatchObject({
      status: "error",
      errorCode: "FORBIDDEN",
      metadata: { path: "/users" },
      requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
    });
  });

  it("空值字段收敛（userId/userName/ip → ''）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    makeDbMock([{ ...operationRow, userId: null, userName: null, ip: null }], 1);

    const out = await callProc(audit.operationLogs, {}, "admin");
    expect(out.items[0]).toMatchObject({ userId: "", userName: "", ip: "" });
  });
});

describe("audit.get（详情单查，P1-6 修复）", () => {
  it("user → 403 FORBIDDEN（S1 收紧：audit.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    const emptyChain = {
      from: mock(() => emptyChain),
      where: mock(() => emptyChain),
      limit: mock(async () => []),
    };
    const selectMock = mock(() => emptyChain);
    mock.module("@/db", () => ({ db: { select: selectMock } }));

    await expect(callProc(audit.get, { id: "log1" }, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("命中登录日志 → type=login 详情", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const loginChain = {
      from: mock(() => loginChain),
      where: mock(() => loginChain),
      limit: mock(async () => [loginRow]),
    };
    mock.module("@/db", () => ({ db: { select: mock(() => loginChain) } }));

    const out = await callProc(audit.get, { id: "log1" }, "admin");
    expect(out).toMatchObject({
      id: "log1",
      type: "login",
      email: "alice@example.com",
      result: "success",
      operationType: null,
      createdAt: isoDate,
    });
  });

  it("命中操作日志 → type=operation 详情", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const loginChain = {
      from: mock(() => loginChain),
      where: mock(() => loginChain),
      limit: mock(async () => []),
    };
    const opChain = {
      from: mock(() => opChain),
      where: mock(() => opChain),
      limit: mock(async () => [operationRow]),
    };
    const selectMock = mock(() => loginChain);
    selectMock.mockReturnValueOnce(loginChain).mockReturnValueOnce(opChain);
    mock.module("@/db", () => ({ db: { select: selectMock } }));

    const out = await callProc(audit.get, { id: "op1" }, "admin");
    expect(out).toMatchObject({
      id: "op1",
      type: "operation",
      userName: "Alice",
      operationType: "CREATE",
      targetResource: "users",
    });
  });

  it("登录/操作日志均不存在 → 404 NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const emptyChain = {
      from: mock(() => emptyChain),
      where: mock(() => emptyChain),
      limit: mock(async () => []),
    };
    const selectMock = mock(() => emptyChain);
    selectMock.mockReturnValueOnce(emptyChain).mockReturnValueOnce(emptyChain);
    mock.module("@/db", () => ({ db: { select: selectMock } }));

    await expect(callProc(audit.get, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
