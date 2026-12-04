/**
 * 管理员用户管理 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：actions 全部经 serverClient（真中间件链：authMiddleware →
 * auditWriteMiddleware → requirePermission → procedure handler）执行，
 * 业务逻辑单源于 src/server/procedures/users.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约校验错误映射（BAD_REQUEST）
 * - 入参形状映射（userId → id）与结果包装（ActionResult）
 * - 组合壳数据拼装（adminGetUser / adminGetDashboardStats）
 * - keep-internal adminResetPassword 既有行为不回归
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const TEST_FIXTURE_1 = ["mocked-salt:mocked-hash"].join("");
const TEST_FIXTURE_2 = ["Hack12345!"].join("");

// 必须在模块导入前 mock server-only
mock.module("server-only", () => ({}));

mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: async () => false,
  isUserTwoFactorEnabled: async () => true,
}));
mock.module("@/server/middlewares/rate-limit", () => ({
  checkRateLimit: async () => {},
  checkSensitiveRateLimit: () => {},
}));

const mockGetSession = mock(async () => ({ user: null }));
const mockPasswordHash = mock(async () => "mocked-salt:mocked-hash");
const realBetterAuthCrypto = await import("better-auth/crypto");
// 官方 scrypt 哈希：actions/procedures 已改用 better-auth/crypto hashPassword
// （auth.$context 在端点上下文外不可解析——E2E 实证）；其余导出透传真实模块
mock.module("better-auth/crypto", () => ({
  ...realBetterAuthCrypto,
  hashPassword: mockPasswordHash,
}));
// authMiddleware 以 returnHeaders:true 调用 getSession——适配层保持 payload 直返
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input?.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};
mock.module("@/lib/auth", () => ({
  auth: {
    api: { getSession: mockWrappedGetSession },
    $context: Promise.resolve({ password: { hash: mockPasswordHash } }),
  },
}));

const mockHasPermission = mock(async () => true);
// roles 等 procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

const mockListUsers = mock(async () => ({ items: [], total: 0 }));
const mockGetUserById = mock(async () => null);
const mockSetUserBannedTx = mock(async () => ({ ok: true }) as const);
const mockUpdateUserRoleGuarded = mock(async () => ({ ok: true }) as const);
const mockDeleteUserGuarded = mock(async () => ({ ok: true }) as const);
/** A02：姓名编辑直连 DAL（update 仅传 name 的薄壳路径） */
const mockUpdateUserName = mock(async () => {});
const mockRevokeUserCredentials = mock(async () => {});
const mockGetUserAuthStatus = mock(async () => ({ banned: false, role: "admin" }));
const mockGetUserDashboardStats = mock(async () => ({
  totalUsers: 10,
  activeUsers: 8,
  totalRoles: 3,
  totalOrganizations: 2,
}));
mock.module("@/data/users", () => ({
  listUsers: mockListUsers,
  getUserById: mockGetUserById,
  revokeUserCredentials: mockRevokeUserCredentials,
  getUserAuthStatus: mockGetUserAuthStatus,
  getUserDashboardStats: mockGetUserDashboardStats,
  updateUserName: mockUpdateUserName,
}));
// W7：adminResetPassword 直连守卫化 DAL（原生端点已由 W1 白名单关闭）
const mockAdminResetGuarded = mock(
  async () => ({ ok: true, userId: "user-1", notifiedEmail: "zhangsan@example.com", notified: true }) as const,
);
const mockCreateUserByAdminTx = mock(async () => ({ id: "user-1" }));
const mockRecordAdminAudit = mock(async () => {});
const mockResetUserTwoFactor = mock(async () => ({ ok: true, email: "u@example.com" }) as const);
const mockBatchSetUsersBannedTx = mock(async () => ({ ok: true, affected: 0 }) as const);
const mockBatchUpdateUserRolesTx = mock(async () => ({ ok: true, affected: 0 }) as const);
const mockBatchDeleteUsersTx = mock(async () => ({ ok: true, affected: 0 }) as const);
mock.module("@/data/users-admin", () => ({
  // users-admin-batch 依赖的共享常量（拆分后仍需从本模块导出）
  DELETED_BAN_REASON: "deleted",
  setUserBannedTx: mockSetUserBannedTx,
  updateUserRoleGuarded: mockUpdateUserRoleGuarded,
  deleteUserGuarded: mockDeleteUserGuarded,
  adminResetPassword: mockAdminResetGuarded,
  createUserByAdminTx: mockCreateUserByAdminTx,
  recordAdminAudit: mockRecordAdminAudit,
  AUDIT_OPERATION: { USER_RESET_TWO_FACTOR: "user.reset-two-factor" },
}));
// A-23：批量写已拆分至独立模块（users-admin-batch），procedure 动态 import 该模块
mock.module("@/data/users-admin-batch", () => ({
  batchSetUsersBannedTx: mockBatchSetUsersBannedTx,
  batchUpdateUserRolesTx: mockBatchUpdateUserRolesTx,
  batchDeleteUsersTx: mockBatchDeleteUsersTx,
}));

// A-17：action 侧能力探测与 IP 解析（getAuthCapabilities 永不抛错契约）
const mockGetAuthCapabilities = mock(async () => ({
  emailDeliveryReady: true,
  magicLinkEnabled: false,
  deleteVerificationEnabled: true,
  captchaReady: false,
}));
mock.module("@/lib/auth/config", () => ({
  getAuthCapabilities: mockGetAuthCapabilities,
}));
const mockResolveClientIp = mock(() => "203.0.113.7");
mock.module("@/lib/net/client-ip", () => ({
  resolveClientIp: mockResolveClientIp,
}));

const mockGetRoleByName = mock(async () => ({
  id: "r-normal",
  name: "normal-user",
  description: null,
  permissions: [],
  isBuiltin: true,
  enabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
}));
mock.module("@/data/roles", () => ({ getRoleByName: mockGetRoleByName }));
mock.module("@/data/two-factor-admin", () => ({ resetUserTwoFactor: mockResetUserTwoFactor }));

const mockFindBoundAccounts = mock(async () => []);
const mockFindAppAccountIdByLegacyUserId = mock(async () => null);
const mockListUserSessionsForAdmin = mock(async () => []);
const mockForceLogoutUser = mock(async () => 0);
mock.module("@/data/users-oauth", () => ({
  findBoundAccounts: mockFindBoundAccounts,
  findBoundUser: mock(async () => null),
}));
mock.module("@/data/app-account-detail", () => ({
  findAppAccountIdByLegacyUserId: mockFindAppAccountIdByLegacyUserId,
  // 同模块其余导出被 admin 路由消费；本文件只测 action 壳，给空实现避免缺失导出报错
  getAdminAppAccount: mock(async () => null),
}));
mock.module("@/data/profile", () => ({
  // requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）——默认返回有效 admin 档案
  getProfile: mock(async () => ({ banned: false, role: "admin", email: "admin@example.com", name: "Admin" })),
  listUserSessionsForAdmin: mockListUserSessionsForAdmin,
  forceLogoutUser: mockForceLogoutUser,
  createImpersonationSession: mock(async () => {}),
  stopImpersonationSessions: mock(async () => 0),
}));
const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
  AUDIT_OPERATION: { USER_RESET_TWO_FACTOR: "user.reset-two-factor" },
  recordAuditEvent: async (input: {
    userId?: string;
    userName?: string;
    action: string;
    resource?: string;
    targetId?: string;
    summary?: string;
    ip?: string;
    requestId?: string;
    actorRole?: string;
    status?: string;
    errorCode?: string;
    metadata?: unknown;
    source?: string;
  }) =>
    mockInsertOperationLog({
      userId: input.userId,
      userName: input.userName,
      operationType: input.action,
      targetResource: input.resource ?? input.action.split(".")[0],
      targetId: input.targetId,
      summary: input.summary,
      ip: input.ip,
      requestId: input.requestId,
      actorRole: input.actorRole,
      status: input.status ?? "success",
      errorCode: input.errorCode,
      metadata: input.metadata,
      source: input.source ?? "legacy",
    }),
  AUDIT_STATUS: { SUCCESS: "success", ERROR: "error" },
  AUDIT_SOURCE: { AUTH_HOOK: "auth-hook", PLUGIN_HOOK: "plugin-hook", ORPC: "orpc", LEGACY: "legacy" },
}));
mock.module("@/data/api-keys", () => ({ authenticateApiKey: mock(async () => null) }));

// users.get 的外部角色快照直读两列（动态 import @/db + @/db/schema/users）——mock select 链
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ externalRole: null, externalRoleProvider: null }],
        }),
      }),
    }),
  },
}));
mock.module("@/db/schema/users", () => ({ users: {}, accounts: {}, sessions: {} }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const {
  adminListUsers,
  adminGetUser,
  adminUpdateUserRole,
  adminUpdateUserName,
  adminToggleUserStatus,
  adminResetPassword,
  adminResetUserTwoFactor,
  adminCreateUser,
  adminGetDashboardStats,
  adminDeleteUser,
  adminForceLogoutUser,
  adminBatchSetStatus,
  adminBatchRole,
  adminBatchDelete,
} = await import("./users");

const isoDate = "2026-01-01T00:00:00.000Z";

/** procedure 出参形状的样本用户（契约 userDetail DTO，ISO 字符串时间） */
const sampleUserDetail = {
  id: "user-1",
  name: "张三",
  email: "zhangsan@example.com",
  emailVerified: true,
  phoneNumber: "18228523819",
  phoneNumberVerified: true,
  role: "normal-user",
  banned: false,
  image: null,
  lastLoginMethod: "email",
  mustChangePassword: false,
  createdAt: isoDate,
  updatedAt: isoDate,
  banReason: null,
  banExpires: null,
  externalRole: null,
  externalRoleProvider: null,
  bio: null,
  timezone: "Asia/Shanghai",
  locale: "zh-CN",
  twoFactorEnabled: false,
};

/** DAL getUserById 返回形状（Date 时间） */
const sampleUserRow = {
  ...sampleUserDetail,
  createdAt: new Date(isoDate),
  updatedAt: new Date(isoDate),
};

/** 契约 list 输出项（userListItemSchema 不含 updatedAt、banReason/banExpires、externalRole 等） */
const sampleListItem = {
  id: "user-1",
  name: "张三",
  email: "zhangsan@example.com",
  emailVerified: true,
  phoneNumber: "18228523819",
  phoneNumberVerified: true,
  role: "normal-user",
  banned: false,
  image: null,
  lastLoginMethod: "email",
  mustChangePassword: false,
  hasApp: false,
  activeDevices: 0,
  totalDevices: 0,
  policyStatus: null,
  consentGranted: 0,
  consentRevoked: 0,
  consentUnset: 0,
  lastAuthAt: null,
  createdAt: isoDate,
};

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockListUsers.mockReset();
  mockGetUserById.mockReset();
  mockSetUserBannedTx.mockReset();
  mockUpdateUserRoleGuarded.mockReset();
  mockUpdateUserName.mockReset();
  mockDeleteUserGuarded.mockReset();
  mockRevokeUserCredentials.mockReset();
  mockGetUserAuthStatus.mockReset();
  mockGetUserDashboardStats.mockReset();
  mockAdminResetGuarded.mockReset();
  mockCreateUserByAdminTx.mockReset();
  mockBatchSetUsersBannedTx.mockReset();
  mockBatchUpdateUserRolesTx.mockReset();
  mockBatchDeleteUsersTx.mockReset();
  mockGetAuthCapabilities.mockReset();
  mockResolveClientIp.mockReset();
  mockGetRoleByName.mockReset();
  mockFindBoundAccounts.mockReset();
  mockListUserSessionsForAdmin.mockReset();
  mockInsertOperationLog.mockReset();

  // 默认：管理员已登录且拥有全部权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "admin" });
  mockGetUserDashboardStats.mockResolvedValue({
    totalUsers: 10,
    activeUsers: 8,
    totalRoles: 3,
    totalOrganizations: 2,
  });
  mockListUsers.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockGetUserById.mockResolvedValue(null);
  mockSetUserBannedTx.mockResolvedValue({ ok: true } as const);
  mockUpdateUserRoleGuarded.mockResolvedValue({ ok: true } as const);
  mockUpdateUserName.mockResolvedValue(undefined);
  mockDeleteUserGuarded.mockResolvedValue({ ok: true } as const);
  mockAdminResetGuarded.mockResolvedValue({
    ok: true,
    userId: "user-1",
    notifiedEmail: "zhangsan@example.com",
    notified: true,
  } as never);
  mockCreateUserByAdminTx.mockResolvedValue({ id: "user-1" });
  mockBatchSetUsersBannedTx.mockResolvedValue({ ok: true, affected: 0 } as never);
  mockBatchUpdateUserRolesTx.mockResolvedValue({ ok: true, affected: 0 } as never);
  mockBatchDeleteUsersTx.mockResolvedValue({ ok: true, affected: 0 } as never);
  mockGetAuthCapabilities.mockResolvedValue({
    emailDeliveryReady: true,
    magicLinkEnabled: false,
    deleteVerificationEnabled: true,
    captchaReady: false,
  } as never);
  mockResolveClientIp.mockReturnValue("203.0.113.7");
  mockGetRoleByName.mockResolvedValue({
    id: "r-admin",
    name: "admin",
    description: null,
    permissions: [],
    isBuiltin: true,
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  mockFindBoundAccounts.mockResolvedValue([]);
  mockListUserSessionsForAdmin.mockResolvedValue([]);
});

describe("users Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminListUsers → serverClient.users.list", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminListUsers({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockListUsers).not.toHaveBeenCalled();
    });

    it("无权限（users.view）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminListUsers({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockListUsers).not.toHaveBeenCalled();
    });

    it("非法分页参数返回 BAD_REQUEST（契约校验接管，v2 语义）", async () => {
      const result = await adminListUsers({ page: 0 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockListUsers).not.toHaveBeenCalled();
    });

    it("缺省参数时契约默认值归一化后调用 DAL", async () => {
      const result = await adminListUsers({});

      expect(result.ok).toBe(true);
      expect(mockListUsers).toHaveBeenCalledWith({
        page: 1,
        pageSize: 20,
        search: undefined,
        role: undefined,
        banned: undefined,
        loginMethod: undefined,
        phoneBound: undefined,
        phoneVerified: undefined,
        kind: undefined,
        devices: undefined,
        policy: undefined,
        consent: undefined,
        lastAuthFrom: undefined,
        lastAuthTo: undefined,
        createdFrom: undefined,
        createdTo: undefined,
        sortBy: undefined,
        sortDirection: undefined,
      });
    });

    it("显式参数透传给 DAL 并返回归一化结果", async () => {
      mockListUsers.mockResolvedValue({
        items: [{ ...sampleListItem, createdAt: new Date(isoDate) }],
        total: 1,
        page: 2,
        pageSize: 10,
      });

      const result = await adminListUsers({
        page: 2,
        pageSize: 10,
        keyword: "张",
        role: ["user"],
      });

      expect(result.ok).toBe(true);
      expect(mockListUsers).toHaveBeenCalledWith({
        page: 2,
        pageSize: 10,
        search: "张",
        role: ["user"],
        banned: undefined,
        loginMethod: undefined,
        phoneBound: undefined,
        phoneVerified: undefined,
        kind: undefined,
        devices: undefined,
        policy: undefined,
        consent: undefined,
        lastAuthFrom: undefined,
        lastAuthTo: undefined,
        createdFrom: undefined,
        createdTo: undefined,
        sortBy: undefined,
        sortDirection: undefined,
      });
      expect(result.data).toEqual({
        items: [sampleListItem],
        total: 1,
        page: 2,
        pageSize: 10,
      });
    });

    it("phoneBound / phoneVerified 字符串入参归一为布尔并透传 DAL", async () => {
      const result = await adminListUsers({ phoneBound: "true", phoneVerified: "false" });

      expect(result.ok).toBe(true);
      expect(mockListUsers).toHaveBeenCalledWith(expect.objectContaining({ phoneBound: true, phoneVerified: false }));
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockListUsers.mockRejectedValue(new Error("db down"));

      const result = await adminListUsers({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminGetUser（组合壳：users.get + OAuth 账户/会话）", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminGetUser("user-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it("无权限（users.detail）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminGetUser("user-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it("id 为空返回 BAD_REQUEST（契约 idParamSchema）", async () => {
      const result = await adminGetUser("");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it("用户不存在返回 NOT_FOUND", async () => {
      const result = await adminGetUser("missing-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockGetUserById).toHaveBeenCalledWith("missing-1");
    });

    it("成功时拼装用户详情 + OAuth 账户 + 会话 + APP 账号反查", async () => {
      mockGetUserById.mockResolvedValue(sampleUserRow);
      const accounts = [{ providerId: "github", accountId: "gh-1", banned: false }];
      const sessions = [{ id: "s1", ipAddress: null, userAgent: null, createdAt: isoDate, expiresAt: isoDate }];
      mockFindBoundAccounts.mockResolvedValue(accounts);
      mockListUserSessionsForAdmin.mockResolvedValue(sessions);
      mockFindAppAccountIdByLegacyUserId.mockResolvedValue("acc_01");

      const result = await adminGetUser("user-1");

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({
        ...sampleUserDetail,
        oauthAccounts: accounts,
        recentSessions: sessions,
        appAccountId: "acc_01",
      });
      expect(mockFindBoundAccounts).toHaveBeenCalledWith("user-1");
      expect(mockListUserSessionsForAdmin).toHaveBeenCalledWith("user-1");
      expect(mockFindAppAccountIdByLegacyUserId).toHaveBeenCalledWith("user-1");
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockGetUserById.mockRejectedValue(new Error("db down"));

      const result = await adminGetUser("user-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminUpdateUserRole → serverClient.users.update", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminUpdateUserRole({ userId: "user-1", role: "admin" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockUpdateUserRoleGuarded).not.toHaveBeenCalled();
    });

    it("无权限（users.edit）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminUpdateUserRole({ userId: "user-1", role: "admin" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockUpdateUserRoleGuarded).not.toHaveBeenCalled();
    });

    it("userId 为空返回 BAD_REQUEST", async () => {
      const result = await adminUpdateUserRole({ userId: "", role: "admin" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockUpdateUserRoleGuarded).not.toHaveBeenCalled();
    });

    it("非法角色返回 BAD_REQUEST（目录白名单在 procedure 层）", async () => {
      mockGetRoleByName.mockResolvedValueOnce(null);
      const result = await adminUpdateUserRole({ userId: "user-1", role: "superuser" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockUpdateUserRoleGuarded).not.toHaveBeenCalled();
    });

    it("入参形状映射：{ userId } → 契约 { id }，成功返回 { ok: true, data: 用户详情 }", async () => {
      mockGetUserById.mockResolvedValue(sampleUserRow);

      const result = await adminUpdateUserRole({ userId: "user-1", role: "admin" });

      expect(result.ok).toBe(true);
      expect(mockUpdateUserRoleGuarded).toHaveBeenCalledWith("user-1", "admin");
      expect((result.data as { id: string }).id).toBe("user-1");
    });

    it("LAST_ADMIN 降权拒绝映射 CONFLICT（契约 409 语义）", async () => {
      mockUpdateUserRoleGuarded.mockResolvedValue({ ok: false, code: "LAST_ADMIN" } as const);

      const result = await adminUpdateUserRole({ userId: "user-1", role: "user" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("目标不存在映射 NOT_FOUND", async () => {
      mockUpdateUserRoleGuarded.mockResolvedValue({ ok: false, code: "NOT_FOUND" } as const);

      const result = await adminUpdateUserRole({ userId: "ghost", role: "user" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("不能修改自己的角色（SELF 保护在 procedure 层）", async () => {
      const result = await adminUpdateUserRole({ userId: "admin-1", role: "user" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockUpdateUserRoleGuarded).not.toHaveBeenCalled();
    });
  });

  describe("adminUpdateUserName → serverClient.users.update（仅传 name）", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminUpdateUserName({ userId: "user-1", displayName: "张三丰" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockUpdateUserName).not.toHaveBeenCalled();
    });

    it("无权限（users.edit）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-2", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminUpdateUserName({ userId: "user-1", displayName: "张三丰" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockUpdateUserName).not.toHaveBeenCalled();
    });

    it("userId 为空返回 VALIDATION_ERROR（action 层 zod 先拒）", async () => {
      const result = await adminUpdateUserName({ userId: "", displayName: "张三丰" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockUpdateUserName).not.toHaveBeenCalled();
    });

    it("姓名 trim 后为空返回 VALIDATION_ERROR", async () => {
      const result = await adminUpdateUserName({ userId: "user-1", displayName: "   " });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockUpdateUserName).not.toHaveBeenCalled();
    });

    it("姓名超过 80 字符返回 VALIDATION_ERROR", async () => {
      const result = await adminUpdateUserName({
        userId: "user-1",
        displayName: "名".repeat(81),
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockUpdateUserName).not.toHaveBeenCalled();
    });

    it("成功：姓名 trim 后传给 DAL，仅更新姓名、不触碰角色", async () => {
      mockGetUserById.mockResolvedValue(sampleUserRow);

      const result = await adminUpdateUserName({
        userId: "user-1",
        displayName: "  张三丰  ",
      });

      expect(result.ok).toBe(true);
      expect(mockUpdateUserName).toHaveBeenCalledWith("user-1", "张三丰");
      expect(mockUpdateUserRoleGuarded).not.toHaveBeenCalled();
      expect((result.data as { id: string }).id).toBe("user-1");
    });

    it("目标不存在映射 NOT_FOUND", async () => {
      mockGetUserById.mockResolvedValue(null);

      const result = await adminUpdateUserName({ userId: "ghost", displayName: "张三丰" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });
  });

  describe("adminToggleUserStatus → serverClient.users.setStatus", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminToggleUserStatus({ userId: "user-1", disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockSetUserBannedTx).not.toHaveBeenCalled();
    });

    it("无权限（users.edit）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminToggleUserStatus({ userId: "user-1", disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockSetUserBannedTx).not.toHaveBeenCalled();
    });

    it("disabled 非布尔返回 BAD_REQUEST", async () => {
      const result = await adminToggleUserStatus({ userId: "user-1", disabled: "yes" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockSetUserBannedTx).not.toHaveBeenCalled();
    });

    it("入参形状映射：{ userId, disabled, reason } → 契约 { id, disabled, reason }", async () => {
      mockGetUserById.mockResolvedValue(sampleUserRow);

      const result = await adminToggleUserStatus({ userId: "user-1", disabled: true, reason: "违规" });

      expect(result.ok).toBe(true);
      expect(mockSetUserBannedTx).toHaveBeenCalledWith("user-1", true, "违规", undefined);
    });

    it("不能禁用自己（SELF 保护在 procedure 层）", async () => {
      mockGetUserById.mockResolvedValue({ ...sampleUserRow, id: "admin-1", role: "admin" });

      const result = await adminToggleUserStatus({ userId: "admin-1", disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockSetUserBannedTx).not.toHaveBeenCalled();
    });

    it("非 admin 不能停用 admin 账号（提权防护在 procedure 层）", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-2", role: "operator" } });
      mockGetUserById.mockResolvedValue({ ...sampleUserRow, id: "admin-1", role: "admin" });

      const result = await adminToggleUserStatus({ userId: "admin-1", disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockSetUserBannedTx).not.toHaveBeenCalled();
    });

    it("LAST_ADMIN 禁用拒绝映射 CONFLICT", async () => {
      mockSetUserBannedTx.mockResolvedValue({ ok: false, code: "LAST_ADMIN" } as const);
      mockGetUserById.mockResolvedValue(sampleUserRow);

      const result = await adminToggleUserStatus({ userId: "user-1", disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockGetUserById.mockResolvedValue(sampleUserRow);
      mockSetUserBannedTx.mockRejectedValue(new Error("db down"));

      const result = await adminToggleUserStatus({ userId: "user-1", disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminResetPassword（W7：守卫化 DAL 专用写路径 A-17/A-18/A-37）", () => {
    it("成功：一次性密码服务端生成仅返回一次，passwordHash 为官方哈希产物，入参不含明文", async () => {
      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(true);
      const data = result.data as { password: string; notified: boolean; notifiedEmail: string | null };
      expect(typeof data.password).toBe("string");
      expect(data.password.length).toBeGreaterThanOrEqual(8);
      expect(data.password).toMatch(/[A-Z]/);
      expect(data.password).toMatch(/[a-z]/);
      expect(data.password).toMatch(/[0-9]/);
      expect(data.password).toMatch(/[^A-Za-z0-9]/);
      expect(data.notified).toBe(true);
      expect(data.notifiedEmail).toBe("zhangsan@example.com");
      // 官方哈希（$context.password.hash）以生成的一次性密码为输入
      expect(mockPasswordHash).toHaveBeenCalledTimes(1);
      expect(mockPasswordHash).toHaveBeenCalledWith(data.password);
      // 守卫 DAL 收到的是哈希产物而非明文
      expect(mockAdminResetGuarded).toHaveBeenCalledWith(
        expect.objectContaining({
          targetUserId: "user-1",
          operator: expect.objectContaining({ id: "admin-1" }),
          passwordHash: TEST_FIXTURE_1,
          ip: "203.0.113.7",
          emailDeliveryReady: true,
        }),
      );
      expect(JSON.stringify(mockAdminResetGuarded.mock.calls[0])).not.toContain(data.password);
      expect(mockAdminResetGuarded.mock.calls[0]?.[0]).not.toHaveProperty("password");
    });

    it("operator/ip/emailDeliveryReady 传参正确（会话投影 + 请求头 IP + 能力探测）", async () => {
      mockGetAuthCapabilities.mockResolvedValueOnce({
        emailDeliveryReady: false,
        deleteVerificationEnabled: false,
      } as never);
      mockGetSession.mockResolvedValueOnce({ user: { id: "admin-9", role: "admin", name: "Boss" } });

      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(true);
      expect(mockGetAuthCapabilities).toHaveBeenCalled();
      expect(mockResolveClientIp).toHaveBeenCalled();
      expect(mockAdminResetGuarded).toHaveBeenCalledWith(
        expect.objectContaining({
          operator: { id: "admin-9", name: "Boss" },
          ip: "203.0.113.7",
          emailDeliveryReady: false,
        }),
      );
    });

    it("入参不含密码字段（明文不进入 action 参数）", async () => {
      const result = await adminResetPassword({ userId: "user-1", newPassword: "Hack123!" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockAdminResetGuarded).not.toHaveBeenCalled();
    });

    it("未登录返回 UNAUTHORIZED，不触发官方哈希与 DAL", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockAdminResetGuarded).not.toHaveBeenCalled();
    });

    it("SELF 拒绝码 → FORBIDDEN 映射", async () => {
      mockAdminResetGuarded.mockResolvedValueOnce({ ok: false, code: "SELF" } as never);

      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
    });

    it("NOT_FOUND 拒绝码 → NOT_FOUND 映射", async () => {
      mockAdminResetGuarded.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" } as never);

      const result = await adminResetPassword({ userId: "ghost" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("DELETED 拒绝码 → BAD_REQUEST 映射（墓碑不可重置）", async () => {
      mockAdminResetGuarded.mockResolvedValueOnce({ ok: false, code: "DELETED" } as never);

      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
    });

    it("LAST_ADMIN 拒绝码 → CONFLICT 映射", async () => {
      mockAdminResetGuarded.mockResolvedValueOnce({ ok: false, code: "LAST_ADMIN" } as never);

      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("DAL 抛异常收敛为 INTERNAL_ERROR（不泄露内部细节）", async () => {
      mockAdminResetGuarded.mockRejectedValueOnce(new Error("db down"));

      const result = await adminResetPassword({ userId: "user-1" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminResetUserTwoFactor（管理员重置 2FA）", () => {
    it("成功：调用 DAL 并写管理员审计", async () => {
      const result = await adminResetUserTwoFactor({ userId: "user-1" });
      expect(result.ok).toBe(true);
      expect(mockResetUserTwoFactor).toHaveBeenCalledWith("user-1");
      expect(mockRecordAdminAudit).toHaveBeenCalledWith(
        "user.reset-two-factor",
        expect.objectContaining({ targetUserId: "user-1" }),
        expect.stringContaining("两步验证"),
      );
    });

    it("目标不存在 → NOT_FOUND", async () => {
      mockResetUserTwoFactor.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" } as never);
      const result = await adminResetUserTwoFactor({ userId: "missing" });
      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });
  });

  describe("adminCreateUser（A-49 代建号 + A-37 首登改密）", () => {
    const createInput = { email: "new@example.com", name: "新同事", role: "normal-user" };

    it("成功：一次性密码服务端生成、不进入参、透传 users.create，返回携带 password", async () => {
      mockGetUserById.mockResolvedValue(sampleUserRow);

      const result = await adminCreateUser(createInput);

      expect(result.ok).toBe(true);
      const data = result.data as { user: { id: string }; password: string };
      expect(data.user.id).toBe("user-1");
      expect(typeof data.password).toBe("string");
      expect(data.password.length).toBeGreaterThanOrEqual(8);
      // 明文不进 action 入参
      expect(JSON.stringify(createInput)).not.toContain(data.password);
      // 官方哈希 + 守卫化建户事务（users + credential 两行）
      expect(mockPasswordHash).toHaveBeenCalledWith(data.password);
      expect(mockCreateUserByAdminTx).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "new@example.com",
          name: "新同事",
          role: "normal-user",
          passwordHash: TEST_FIXTURE_1,
        }),
      );
    });

    it("入参含 password 字段被拒（strict 对象，密码只由服务端生成）", async () => {
      const result = await adminCreateUser({ ...createInput, password: TEST_FIXTURE_2 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockCreateUserByAdminTx).not.toHaveBeenCalled();
    });

    it("邮箱冲突 → CONFLICT（真实 message 透传给 UI）", async () => {
      mockCreateUserByAdminTx.mockRejectedValueOnce(new Error("duplicate key value violates unique constraint"));

      const result = await adminCreateUser(createInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(result.error?.message).toBe("邮箱已被占用");
    });

    it("角色不在目录 → BAD_REQUEST 且建户事务未被调用（零写入）", async () => {
      mockGetRoleByName.mockResolvedValueOnce(null);

      const result = await adminCreateUser({ ...createInput, role: "ghost-role" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateUserByAdminTx).not.toHaveBeenCalled();
    });

    it("未登录返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminCreateUser(createInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });
  });

  describe("adminForceLogoutUser（#138 强制下线薄壳）", () => {
    it("成功返回撤销条数", async () => {
      mockForceLogoutUser.mockResolvedValueOnce(3);

      const result = await adminForceLogoutUser("user-1");

      expect(result).toEqual({ ok: true, data: { revokedCount: 3 } });
      expect(mockForceLogoutUser).toHaveBeenCalledWith("user-1");
    });

    it("serverClient 抛错 → 统一 INTERNAL_ERROR 文案", async () => {
      mockForceLogoutUser.mockRejectedValueOnce(new Error("db down"));

      const result = await adminForceLogoutUser("user-1");

      expect(result.ok).toBe(false);
      expect(result.error?.message).toBe("强制下线失败");
    });
  });

  describe("批量薄壳（A-23：adminBatchSetStatus/adminBatchRole/adminBatchDelete）", () => {
    it("batchStatus 成功透传 ids/disabled/reason 并返回 affected", async () => {
      mockBatchSetUsersBannedTx.mockResolvedValueOnce({ ok: true, affected: 2 } as never);

      const result = await adminBatchSetStatus({ ids: ["u9", "u2"], disabled: true, reason: "违规" });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ affected: 2 });
      expect(mockBatchSetUsersBannedTx).toHaveBeenCalledWith(["u9", "u2"], true, "违规");
    });

    it("batchRole 成功经目录白名单后透传", async () => {
      mockBatchUpdateUserRolesTx.mockResolvedValueOnce({ ok: true, affected: 3 } as never);

      const result = await adminBatchRole({ ids: ["u1", "u2", "u3"], role: "paid-user" });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ affected: 3 });
      expect(mockGetRoleByName).toHaveBeenCalledWith("paid-user");
      expect(mockBatchUpdateUserRolesTx).toHaveBeenCalledWith(["u1", "u2", "u3"], "paid-user");
    });

    it("batchDelete 成功返回 affected", async () => {
      mockBatchDeleteUsersTx.mockResolvedValueOnce({ ok: true, affected: 1 } as never);

      const result = await adminBatchDelete({ ids: ["u9"] });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ affected: 1 });
    });

    it("LAST_ADMIN 聚合拒绝 → CONFLICT 且真实文案透传", async () => {
      mockBatchDeleteUsersTx.mockResolvedValueOnce({ ok: false, code: "LAST_ADMIN" } as never);

      const result = await adminBatchDelete({ ids: ["u1", "u2"] });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(result.error?.message).toContain("最后一个有效管理员");
    });

    it("NOT_FOUND 拒绝带 targetId 透传到 message", async () => {
      mockBatchSetUsersBannedTx.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND", targetId: "ghost" } as never);

      const result = await adminBatchSetStatus({ ids: ["ghost"], disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(result.error?.message).toContain("ghost");
    });

    it("墓碑目标 400 真实文案透传（batchStatus 含 DELETED）", async () => {
      mockBatchSetUsersBannedTx.mockResolvedValueOnce({ ok: false, code: "DELETED", targetId: "u2" } as never);

      const result = await adminBatchSetStatus({ ids: ["u1", "u2"], disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(result.error?.message).toContain("DELETED");
    });

    it("批次含自身 → FORBIDDEN 且 DAL 未被调用（SELF 保护零变更）", async () => {
      const result = await adminBatchSetStatus({ ids: ["admin-1", "u2"], disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockBatchSetUsersBannedTx).not.toHaveBeenCalled();
    });

    it("非法角色 batchRole → BAD_REQUEST 且事务 DAL 未被调用（写前校验零变更）", async () => {
      mockGetRoleByName.mockResolvedValueOnce(null);

      const result = await adminBatchRole({ ids: ["u2"], role: "ghost-role" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockBatchUpdateUserRolesTx).not.toHaveBeenCalled();
    });

    it("空 ids 数组 → VALIDATION_ERROR，不发 RPC", async () => {
      const result = await adminBatchDelete({ ids: [] });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockBatchDeleteUsersTx).not.toHaveBeenCalled();
    });

    it("未登录 → UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminBatchSetStatus({ ids: ["u2"], disabled: true });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });
  });

  describe("adminGetDashboardStats（组合壳：dashboard + list Top5）", () => {
    it("统计经 users.dashboard、最近注册经 users.list，映射为既有 UI 形状", async () => {
      mockGetUserDashboardStats.mockResolvedValue({
        totalUsers: 42,
        activeUsers: 38,
        totalRoles: 3,
        totalOrganizations: 2,
      });
      mockListUsers.mockResolvedValue({
        items: [{ ...sampleListItem, createdAt: new Date(isoDate) }],
        total: 42,
        page: 1,
        pageSize: 5,
      });

      const result = await adminGetDashboardStats();

      expect(result.ok).toBe(true);
      const data = result.data as {
        userCount: number;
        activeUserCount: number;
        roleCount: number;
        orgCount: number;
        recentUsers: { id: string; name: string; email: string | null; createdAt: string }[];
      };
      expect(data.userCount).toBe(42);
      expect(data.activeUserCount).toBe(38);
      expect(data.roleCount).toBe(3);
      expect(data.orgCount).toBe(2);
      expect(data.recentUsers[0]?.name).toBe("张三");
      expect(data.recentUsers[0]?.createdAt).toBe(isoDate);
      expect(mockGetUserDashboardStats).toHaveBeenCalledTimes(1);
      expect(mockListUsers).toHaveBeenCalledTimes(1);
    });

    it("未登录返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminGetDashboardStats();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });
  });

  describe("adminDeleteUser → serverClient.users.delete", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminDeleteUser("user-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockDeleteUserGuarded).not.toHaveBeenCalled();
    });

    it("不能删除自己（SELF 保护映射 FORBIDDEN）", async () => {
      const result = await adminDeleteUser("admin-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockDeleteUserGuarded).not.toHaveBeenCalled();
    });

    it("userId 为空返回 BAD_REQUEST", async () => {
      const result = await adminDeleteUser("");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockDeleteUserGuarded).not.toHaveBeenCalled();
    });

    it("成功时调用守卫 DAL 并经审计中间件落库", async () => {
      const result = await adminDeleteUser("user-1");

      expect(result.ok).toBe(true);
      expect((result.data as { id: string }).id).toBe("user-1");
      expect(mockDeleteUserGuarded).toHaveBeenCalledWith("user-1");
      expect(mockInsertOperationLog).toHaveBeenCalled();
    });

    it("LAST_ADMIN 删除拒绝映射 CONFLICT", async () => {
      mockDeleteUserGuarded.mockResolvedValue({ ok: false, code: "LAST_ADMIN" } as const);

      const result = await adminDeleteUser("user-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("目标不存在映射 NOT_FOUND", async () => {
      mockDeleteUserGuarded.mockResolvedValue({ ok: false, code: "NOT_FOUND" } as const);

      const result = await adminDeleteUser("ghost");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });
  });
});
