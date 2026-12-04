/**
 * Users oRPC Procedure 测试（契约 §7.2.1）
 *
 * - 认证：未登录 → UNAUTHORIZED(401)
 * - 权限：user 角色访问 Admin 专属点（list/get/dashboard/delete/forceLogout 等，S1 收紧）→ FORBIDDEN(403)
 * - 行为：list 分页映射、get/create 404/409、update/setStatus 透传 DAL
 * - 越权/不存在统一 404 模糊
 *
 * @remarks
 * 通过 @orpc/server 的 call() 直接调用 procedure（中间件链真实执行），
 * 用 mock.module 隔离 auth 会话与 DAL。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const TEST_FIXTURE_1 = ["password123"].join("");
const TEST_FIXTURE_2 = ["fixture-salt:fixture-hash"].join("");
const TEST_FIXTURE_3 = ["session-token-1"].join("");
const TEST_FIXTURE_4 = ["session-token-2"].join("");

mock.module("server-only", () => ({}));

// ─── 依赖 mock ──────────────────────────────────────

const mockGetSession = mock(async () => ({ user: null }));
const mockPasswordHash = mock(async () => "fixture-salt:fixture-hash");
const realBetterAuthCrypto = await import("better-auth/crypto");
// 官方 scrypt 哈希：actions/procedures 已改用 better-auth/crypto hashPassword
// （auth.$context 在端点上下文外不可解析——E2E 实证）；其余导出透传真实模块
mock.module("better-auth/crypto", () => ({
  ...realBetterAuthCrypto,
  hashPassword: mockPasswordHash,
}));
const mockAuthCreateUser = mock(async () => ({ user: { id: "u1" } }));
const mockListUserSessions = mock(async () => ({ sessions: [] as unknown[] }));
const mockRevokeUserSession = mock(async () => ({ success: true }));
// W7：authenticateSession 以 returnHeaders:true 调用 getSession——适配层保持
// mockGetSession 的 payload 直返测试契约
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};

mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: mockWrappedGetSession,
      createUser: mockAuthCreateUser,
      // Phase 3：会话列表/吊销走官方 admin 通道（server-only）
      listUserSessions: mockListUserSessions,
      revokeUserSession: mockRevokeUserSession,
    },
    // 真实实例：auth.$context 为 Promise（procedure 内 await 取 password.hash）
    $context: Promise.resolve({ password: { hash: mockPasswordHash } }),
  },
}));

const mockGetProfile = mock(async () => null);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
  forceLogoutUser: mock(async () => 0),
  listUserSessionsForAdmin: mock(async () => []),
  createImpersonationSession: mock(async () => {}),
}));

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const mockListUsers = mock(async () => ({ items: [], total: 0 }));
const mockGetUserById = mock(async () => null);
const mockUpdateUserName = mock(async () => {});
const mockSetUserBannedTx = mock(async () => ({ ok: true }) as const);
const mockUpdateUserRoleGuarded = mock(async () => ({ ok: true }) as const);
const mockDeleteUserGuarded = mock(async () => ({ ok: true }) as const);
const mockGetUserDashboardStats = mock(async () => ({}));
mock.module("@/data/users", () => ({
  listUsers: mockListUsers,
  getUserById: mockGetUserById,
  updateUserName: mockUpdateUserName,
  getUserDashboardStats: mockGetUserDashboardStats,
}));
const mockCreateUserByAdminTx = mock(async () => ({ id: "u1" }));
const mockBatchSetUsersBannedTx = mock(async () => ({ ok: true, affected: 0 }) as const);
const mockBatchUpdateUserRolesTx = mock(async () => ({ ok: true, affected: 0 }) as const);
const mockBatchDeleteUsersTx = mock(async () => ({ ok: true, affected: 0 }) as const);
mock.module("@/data/users-admin", () => ({
  // users-admin-batch 依赖的共享常量（拆分后仍需从本模块导出）
  DELETED_BAN_REASON: "deleted",
  createUserByAdminTx: mockCreateUserByAdminTx,
  setUserBannedTx: mockSetUserBannedTx,
  deleteUserGuarded: mockDeleteUserGuarded,
  updateUserRoleGuarded: mockUpdateUserRoleGuarded,
}));
// A-23：批量写已拆分至独立模块（users-admin-batch），procedure 动态 import 该模块
mock.module("@/data/users-admin-batch", () => ({
  batchSetUsersBannedTx: mockBatchSetUsersBannedTx,
  batchUpdateUserRolesTx: mockBatchUpdateUserRolesTx,
  batchDeleteUsersTx: mockBatchDeleteUsersTx,
}));

const mockGetRoleByName = mock(async () => ({ id: "r1", name: "normal-user", enabled: true }));
mock.module("@/data/roles", () => ({
  getRoleByName: mockGetRoleByName,
}));

// OCR-M1：hasPermission 现查库校验内置角色 enabled——测试 mock 权限判定
// （admin 恒过，其余角色按用例 mock）
const mockHasPermission = mock(async () => false);
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));

const { call } = await import("@orpc/server");
const { users } = await import("./users");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

const sampleUser = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  emailVerified: true,
  phoneNumber: null,
  phoneNumberVerified: false,
  role: "normal-user",
  banned: false,
  image: null,
  lastLoginMethod: "email",
  mustChangePassword: false,
  createdAt: new Date(isoDate),
  updatedAt: new Date(isoDate),
  banReason: null,
  banExpires: null,
  bio: "平台管理员",
  timezone: "Asia/Shanghai",
  locale: "zh-CN",
  twoFactorEnabled: true,
  hasApp: false,
  activeDevices: 0,
  totalDevices: 0,
  policyStatus: null,
  consentGranted: 0,
  consentRevoked: 0,
  consentUnset: 0,
  lastAuthAt: null,
};

function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? { id: "u1", email: "alice@example.com", name: "Alice", role } : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

function sessionUser(role: string) {
  return { id: "u1", email: "alice@example.com", name: "Alice", role };
}

async function callProc(proc: unknown, input: unknown, role: string | null) {
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["users", "list"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockInsertOperationLog.mockReset();
  mockListUsers.mockReset();
  mockGetUserById.mockReset();
  mockUpdateUserName.mockReset();
  mockSetUserBannedTx.mockReset();
  mockUpdateUserRoleGuarded.mockReset();
  mockDeleteUserGuarded.mockReset();
  mockGetUserDashboardStats.mockReset();
  mockBatchSetUsersBannedTx.mockReset();
  mockBatchUpdateUserRolesTx.mockReset();
  mockBatchDeleteUsersTx.mockReset();
  mockCreateUserByAdminTx.mockReset();
  mockGetRoleByName.mockReset();
  mockHasPermission.mockReset();
  mockListUserSessions.mockReset();
  mockRevokeUserSession.mockReset();

  // 默认权限判定：admin 角色恒过（其他角色由用例覆盖）
  mockHasPermission.mockImplementation(async (role: string) => role === "admin");

  mockListUserSessions.mockResolvedValue({ sessions: [] });
  mockRevokeUserSession.mockResolvedValue({ success: true });

  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListUsers.mockResolvedValue({ items: [], total: 0 });
  mockGetUserById.mockResolvedValue(null);
  mockCreateUserByAdminTx.mockResolvedValue({ id: "u1" });
  mockBatchSetUsersBannedTx.mockResolvedValue({ ok: true, affected: 0 } as never);
  mockBatchUpdateUserRolesTx.mockResolvedValue({ ok: true, affected: 0 } as never);
  mockBatchDeleteUsersTx.mockResolvedValue({ ok: true, affected: 0 } as never);
  mockGetRoleByName.mockResolvedValue({ id: "r1", name: "normal-user", enabled: true });
  mockDeleteUserGuarded.mockResolvedValue({ ok: true } as const);
  mockGetUserDashboardStats.mockResolvedValue({
    totalUsers: 0,
    activeUsers: 0,
    totalRoles: 0,
    totalOrganizations: 0,
  });
});

describe("users.list", () => {
  it("未登录 → 401 UNAUTHORIZED", async () => {
    await expect(callProc(users.list, {}, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧：users.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockListUsers.mockResolvedValue({ items: [sampleUser], total: 1 });

    await expect(callProc(users.list, {}, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockListUsers).not.toHaveBeenCalled();
  });

  it("admin 角色可访问（users.view），分页默认值 1/20", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListUsers.mockResolvedValue({ items: [sampleUser], total: 1 });

    const out = await callProc(users.list, {}, "admin");
    expect(mockListUsers).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 20 }));
    expect(out).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(out.items[0]).toMatchObject({ id: "u1", createdAt: isoDate });
  });

  it("分页参数透传 DAL，日期序列化为 ISO", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListUsers.mockResolvedValue({ items: [sampleUser], total: 1 });

    await callProc(users.list, { page: 2, pageSize: 50 }, "admin");
    expect(mockListUsers).toHaveBeenCalledWith(expect.objectContaining({ page: 2, pageSize: 50, search: undefined }));
  });

  it("banned/loginMethod 筛选透传 DAL（P1-7 修复）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListUsers.mockResolvedValue({ items: [], total: 0 });

    await callProc(users.list, { banned: true, loginMethod: "email" }, "admin");
    expect(mockListUsers).toHaveBeenCalledWith(expect.objectContaining({ banned: true, loginMethod: "email" }));
  });

  it("keyword / phoneBound / phoneVerified 筛选透传 DAL，输出含手机号字段", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListUsers.mockResolvedValue({
      items: [{ ...sampleUser, phoneNumber: "18228523819", phoneNumberVerified: true }],
      total: 1,
    });

    const out = await callProc(users.list, { keyword: "18228523819", phoneBound: true, phoneVerified: true }, "admin");

    expect(mockListUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        search: "18228523819",
        phoneBound: true,
        phoneVerified: true,
      }),
    );
    expect(out.items[0]).toMatchObject({
      phoneNumber: "18228523819",
      phoneNumberVerified: true,
    });
  });
});

describe("users.get", () => {
  it("user → 403 FORBIDDEN（S1 收紧：users.detail 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetUserById.mockResolvedValue(sampleUser);

    await expect(callProc(users.get, { id: "u1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockGetUserById).not.toHaveBeenCalled();
  });

  it("admin 角色可访问（users.detail），返回详情 DTO", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetUserById.mockResolvedValue(sampleUser);
    // v2.2：getExternalRoleSnapshot 直读 external_role 两列（@/db select 链）
    const chain = {
      from: mock(() => chain),
      where: mock(() => chain),
      limit: mock(async () => [{ externalRole: null, externalRoleProvider: null }]),
    };
    mock.module("@/db", () => ({ db: { select: mock(() => chain) } }));

    const out = await callProc(users.get, { id: "u1" }, "admin");
    expect(out).toMatchObject({
      id: "u1",
      name: "Alice",
      banExpires: null,
      updatedAt: isoDate,
      externalRole: null,
      externalRoleProvider: null,
      bio: "平台管理员",
      timezone: "Asia/Shanghai",
      locale: "zh-CN",
      twoFactorEnabled: true,
    });
  });

  it("用户不存在 → 404 NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetUserById.mockResolvedValue(null);

    await expect(callProc(users.get, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("users.create（Admin 专属）", () => {
  it("user 角色 → 403 FORBIDDEN（P0-1 修复：users.create 回归 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(
      callProc(users.create, { name: "Alice", email: "a@example.com", password: TEST_FIXTURE_1 }, "normal-user"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCreateUserByAdminTx).not.toHaveBeenCalled();
  });

  it("admin 创建用户（users.create），返回详情 DTO", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockCreateUserByAdminTx.mockResolvedValue({ id: "u1" });
    mockGetUserById.mockResolvedValue(sampleUser);

    const out = await callProc(
      users.create,
      { name: "Alice", email: "a@example.com", password: TEST_FIXTURE_1 },
      "admin",
    );
    expect(mockPasswordHash).toHaveBeenCalledWith("password123");
    expect(mockCreateUserByAdminTx).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Alice", role: "normal-user", passwordHash: TEST_FIXTURE_2 }),
    );
    expect(out).toMatchObject({ id: "u1" });
  });

  it("邮箱唯一冲突 → 409 CONFLICT", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockCreateUserByAdminTx.mockRejectedValue(new Error("duplicate key value violates unique constraint"));

    await expect(
      callProc(users.create, { name: "B", email: "b@example.com", password: TEST_FIXTURE_1 }, "admin"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("users.delete（Admin 专属）", () => {
  it("user 角色 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(users.delete, { id: "u2" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockDeleteUserGuarded).not.toHaveBeenCalled();
  });

  it("admin 删除成功返回 id；不存在 → 404（守卫 DAL 事务内判定）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockDeleteUserGuarded.mockResolvedValue({ ok: true } as const);
    await expect(callProc(users.delete, { id: "u2" }, "admin")).resolves.toBeUndefined();
    expect(mockDeleteUserGuarded).toHaveBeenCalledWith("u2");

    mockDeleteUserGuarded.mockResolvedValue({ ok: false, code: "NOT_FOUND" } as const);
    await expect(callProc(users.delete, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("最后 admin → 409 CONFLICT", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockDeleteUserGuarded.mockResolvedValue({ ok: false, code: "LAST_ADMIN" } as const);

    await expect(callProc(users.delete, { id: "u2" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("users.forceLogout / sessions（Admin 专属）", () => {
  it("user 角色 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(users.forceLogout, { id: "u2" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(callProc(users.sessions, { id: "u2" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("admin 强制下线返回条数；会话列表经官方通道序列化并标记代登录", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });

    const { forceLogoutUser } = await import("@/data/profile");
    (forceLogoutUser as ReturnType<typeof mock>).mockResolvedValue(3);
    await expect(callProc(users.forceLogout, { id: "u2" }, "admin")).resolves.toEqual({
      revokedCount: 3,
    });

    mockListUserSessions.mockResolvedValue({
      sessions: [
        {
          id: "s1",
          token: TEST_FIXTURE_3,
          ipAddress: "127.0.0.1",
          userAgent: null,
          createdAt: new Date(isoDate),
          expiresAt: new Date(isoDate),
          impersonatedBy: "admin-9",
        },
        {
          id: "s2",
          token: TEST_FIXTURE_4,
          ipAddress: null,
          userAgent: "ua",
          createdAt: new Date(isoDate),
          expiresAt: new Date(isoDate),
        },
      ],
    });
    const sessionsOut = await callProc(users.sessions, { id: "u2" }, "admin");
    expect(mockListUserSessions).toHaveBeenCalledWith(expect.objectContaining({ body: { userId: "u2" } }));
    expect(sessionsOut).toHaveLength(2);
    expect(sessionsOut[0]).toMatchObject({
      id: "s1",
      ipAddress: "127.0.0.1",
      createdAt: isoDate,
      expiresAt: isoDate,
      impersonatedBy: "admin-9",
    });
    expect(sessionsOut[1]).toMatchObject({ impersonatedBy: null });
    // 会话令牌绝不下发
    expect(JSON.stringify(sessionsOut)).not.toContain("session-token");
  });

  it("revokeSession：服务端按会话 ID 查令牌后调用官方吊销端点", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListUserSessions.mockResolvedValue({
      sessions: [
        {
          id: "s1",
          token: TEST_FIXTURE_3,
          createdAt: new Date(isoDate),
          expiresAt: new Date(isoDate),
        },
      ],
    });

    await expect(callProc(users.revokeSession, { id: "u2", sessionId: "s1" }, "admin")).resolves.toBeUndefined();
    expect(mockRevokeUserSession).toHaveBeenCalledWith(
      expect.objectContaining({ body: { sessionToken: "session-token-1" } }),
    );
  });

  it("revokeSession：会话不存在/不属于目标用户 → 404，且不调用吊销端点", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListUserSessions.mockResolvedValue({ sessions: [] });

    await expect(callProc(users.revokeSession, { id: "u2", sessionId: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(mockRevokeUserSession).not.toHaveBeenCalled();
  });

  it("revokeSession：user 角色 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(users.revokeSession, { id: "u2", sessionId: "s1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("users.update / setStatus / batchStatus / batchRole / batchDelete", () => {
  it("update 传 role 时调用守卫 DAL（LAST_ADMIN 事务内判定，OCR-H5）并返回最新详情（admin）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockUpdateUserRoleGuarded.mockResolvedValue({ ok: true } as const);
    mockGetUserById.mockResolvedValue(sampleUser);

    await callProc(users.update, { id: "u2", role: "admin" }, "admin");
    expect(mockUpdateUserRoleGuarded).toHaveBeenCalledWith("u2", "admin");
  });

  it("update 降权最后 admin → 409 CONFLICT（OCR-H5）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockUpdateUserRoleGuarded.mockResolvedValue({ ok: false, code: "LAST_ADMIN" } as const);

    await expect(callProc(users.update, { id: "u2", role: "normal-user" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("update 改 role：非 admin → 403（提权防护 P0-1）；改自身 role → 403（SELF 保护）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(users.update, { id: "u2", role: "admin" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(callProc(users.update, { id: "u1", role: "admin" }, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("update 目标不存在 → 404", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetUserById.mockResolvedValue(null);

    await expect(callProc(users.update, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("setStatus 透传 disabled/reason 给事务 DAL（admin）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockSetUserBannedTx.mockResolvedValue({ ok: true } as const);
    mockUpdateUserRoleGuarded.mockResolvedValue({ ok: true } as const);
    mockGetUserById.mockResolvedValue(sampleUser);

    await callProc(users.setStatus, { id: "u2", disabled: true, reason: "违规" }, "admin");
    expect(mockSetUserBannedTx).toHaveBeenCalledWith("u2", true, "违规", undefined);
  });

  it("setStatus：banReason 优先于兼容别名 reason，banExpiresIn（秒）透传", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockSetUserBannedTx.mockResolvedValue({ ok: true } as const);
    mockGetUserById.mockResolvedValue(sampleUser);

    await callProc(
      users.setStatus,
      { id: "u2", disabled: true, reason: "旧字段", banReason: "新字段", banExpiresIn: 604800 },
      "admin",
    );
    expect(mockSetUserBannedTx).toHaveBeenCalledWith("u2", true, "新字段", 604800);
  });

  it("setStatus：banExpiresIn 非法值（0/负数/超 365 天/小数）→ BAD_REQUEST，不写库", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetUserById.mockResolvedValue(sampleUser);

    for (const banExpiresIn of [0, -1, 31_536_001, 1.5]) {
      await expect(
        callProc(users.setStatus, { id: "u2", disabled: true, banExpiresIn }, "admin"),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mockSetUserBannedTx).not.toHaveBeenCalled();
  });

  it("batchStatus/batchRole/batchDelete 经全或无 Tx DAL 返回 affected（A-23）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockBatchSetUsersBannedTx.mockResolvedValueOnce({ ok: true, affected: 2 } as never);
    mockBatchUpdateUserRolesTx.mockResolvedValueOnce({ ok: true, affected: 2 } as never);
    mockBatchDeleteUsersTx.mockResolvedValueOnce({ ok: true, affected: 1 } as never);

    await expect(
      callProc(users.batchStatus, { ids: ["u9", "u2"], disabled: true, reason: "违规" }, "admin"),
    ).resolves.toEqual({ affected: 2 });
    expect(mockBatchSetUsersBannedTx).toHaveBeenCalledWith(["u9", "u2"], true, "违规");

    await expect(callProc(users.batchRole, { ids: ["u9", "u2"], role: "admin" }, "admin")).resolves.toEqual({
      affected: 2,
    });
    expect(mockBatchUpdateUserRolesTx).toHaveBeenCalledWith(["u9", "u2"], "admin");

    await expect(callProc(users.batchDelete, { ids: ["u9"] }, "admin")).resolves.toEqual({
      affected: 1,
    });
    expect(mockBatchDeleteUsersTx).toHaveBeenCalledWith(["u9"]);
  });

  it("batchRole：非 admin 调用 → 403 且事务 DAL 零调用（提权防护 B 组 P0）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    // 有 users.edit 权限但不是 admin：403 必须来自提权守卫而非中间件
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockHasPermission.mockImplementation(async () => true);

    await expect(callProc(users.batchRole, { ids: ["u9", "u2"], role: "admin" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockBatchUpdateUserRolesTx).not.toHaveBeenCalled();
  });

  it("setStatus：非 admin 停用 admin 账号 → 403 且不写库（提权防护 B 组 P0）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    // 有 users.edit 权限但不是 admin：403 必须来自提权守卫而非中间件
    mockHasPermission.mockImplementation(async () => true);
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetUserById.mockResolvedValue({ ...sampleUser, id: "u2", role: "admin" });

    await expect(callProc(users.setStatus, { id: "u2", disabled: true }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockSetUserBannedTx).not.toHaveBeenCalled();
  });

  it("batchRole 非法角色 → 400 BAD_REQUEST 且事务 DAL 未被调用（写前目录校验零变更）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleByName.mockResolvedValueOnce(null);

    await expect(callProc(users.batchRole, { ids: ["u9", "u2"], role: "ghost-role" }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mockBatchUpdateUserRolesTx).not.toHaveBeenCalled();
  });

  it("batch LAST_ADMIN 聚合拒绝 → 409 CONFLICT（整批回滚语义）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockBatchDeleteUsersTx.mockResolvedValueOnce({ ok: false, code: "LAST_ADMIN" } as never);

    await expect(callProc(users.batchDelete, { ids: ["u2", "u3"] }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("batch NOT_FOUND → 404 且 message 携带 targetId", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockBatchSetUsersBannedTx.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND", targetId: "ghost" } as never);

    await expect(callProc(users.batchStatus, { ids: ["ghost"], disabled: true }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "目标不存在：ghost",
    });
  });

  it("batch DELETED 墓碑目标 → 400 BAD_REQUEST（与单条路径同语义）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockBatchSetUsersBannedTx.mockResolvedValueOnce({ ok: false, code: "DELETED", targetId: "u3" } as never);

    await expect(callProc(users.batchStatus, { ids: ["u2", "u3"], disabled: true }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("batch 系列批次含自身 → FORBIDDEN（SELF 保护）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });

    await expect(callProc(users.batchStatus, { ids: ["u1", "u2"], disabled: true }, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(callProc(users.batchDelete, { ids: ["u1"] }, "admin")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callProc(users.batchRole, { ids: ["u1"], role: "admin" }, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockBatchSetUsersBannedTx).not.toHaveBeenCalled();
    expect(mockBatchDeleteUsersTx).not.toHaveBeenCalled();
    expect(mockBatchUpdateUserRolesTx).not.toHaveBeenCalled();
  });
});

describe("users.dashboard", () => {
  it("user → 403 FORBIDDEN（S1 收紧：users.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetUserDashboardStats.mockResolvedValue({
      totalUsers: 10,
      activeUsers: 8,
      totalRoles: 3,
      totalOrganizations: 2,
    });

    await expect(callProc(users.dashboard, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockGetUserDashboardStats).not.toHaveBeenCalled();
  });

  it("dashboard 返回统计（users.view）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetUserDashboardStats.mockResolvedValue({
      totalUsers: 10,
      activeUsers: 8,
      totalRoles: 3,
      totalOrganizations: 2,
    });

    await expect(callProc(users.dashboard, undefined, "admin")).resolves.toEqual({
      totalUsers: 10,
      activeUsers: 8,
      totalRoles: 3,
      totalOrganizations: 2,
    });
  });
});
