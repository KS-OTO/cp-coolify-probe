/**
 * API Key Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：list / create / revoke / adminList 全部经 serverClient（真中间件链：
 * authMiddleware → auditWriteMiddleware → requireAuth/requirePermission →
 * procedure handler）执行，业务逻辑单源于 src/server/procedures/api-keys.ts；
 * 本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约校验错误映射（BAD_REQUEST，v2 语义）
 * - 入参形状映射与结果包装（ActionResult，UI 形状不变）
 * - 组合壳数据拼装（adminListApiKeys：契约数组 → { items, total } + 用户名补齐）
 * - keep-internal adminRevokeApiKey 既有行为不回归
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only
mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetSession = mock(async () => ({ user: null }));
// authMiddleware 以 returnHeaders:true 调用 getSession——适配层保持 payload 直返
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input?.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};
mock.module("@/lib/auth", () => ({
  auth: {
    api: { getSession: mockWrappedGetSession },
    $context: Promise.resolve({ password: { hash: mock(async () => "mocked-salt:mocked-hash") } }),
  },
}));

const mockHasPermission = mock(async () => false);
// roles 等 procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

const mockListApiKeysByUser = mock(async () => []);
const mockListPluginApiKeysByUser = mock(async () => []);
const mockCreateApiKey = mock(async () => null);
const mockRevokeApiKey = mock(async () => false);
const mockDeleteRevokedApiKey = mock(async () => false);
const mockRenewApiKeyExpiry = mock(async () => false);
const mockGetApiKeyById = mock(async () => null);
const mockAuthenticateApiKey = mock(async () => null);
const mockListAllApiKeysAdmin = mock(async () => ({ items: [], total: 0 }));
// 管理台合并列表入口（A-15/A-26：DAL 单源合并）由 mockAdminRows 驱动，异常沿用 mockDbThrows。
// 分页/搜索按契约端点语义模拟（真实实现见 src/data/api-keys-admin.ts）。
const mockPageApiKeysForAdmin = mock(async (query: { page: number; pageSize: number; search: string | null }) => {
  if (mockDbThrows) throw new Error("db boom");
  const needle = query.search?.toLowerCase() ?? null;
  const matched =
    needle === null ? mockAdminRows : mockAdminRows.filter((row) => JSON.stringify(row).toLowerCase().includes(needle));
  const start = (query.page - 1) * query.pageSize;
  return {
    items: matched.slice(start, start + query.pageSize),
    total: matched.length,
    capped: false,
  };
});
mock.module("@/data/api-keys", () => ({
  listApiKeysByUser: mockListApiKeysByUser,
  listPluginApiKeysByUser: mockListPluginApiKeysByUser,
  listOrganizationApiKeysByCreator: mock(async () => []),
  pageApiKeysForAdmin: mockPageApiKeysForAdmin as never,
  createApiKey: mockCreateApiKey,
  revokeApiKey: mockRevokeApiKey,
  deleteRevokedApiKey: mockDeleteRevokedApiKey,
  renewApiKeyExpiry: mockRenewApiKeyExpiry,
  getApiKeyById: mockGetApiKeyById,
  authenticateApiKey: mockAuthenticateApiKey,
  listAllApiKeysAdmin: mockListAllApiKeysAdmin,
}));

const mockGetProfile = mock(async () => null);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
  forceLogoutUser: mock(async () => 0),
  listUserSessionsForAdmin: mock(async () => []),
  createImpersonationSession: mock(async () => {}),
  stopImpersonationSessions: mock(async () => 0),
}));

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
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

// requireAdmin（keep-internal adminRevokeApiKey）以 DB 实时档案判定管理员
mock.module("@/data/users", () => ({
  // W3 改造后 requireAdmin 以 DB 实时档案判定：角色随会话 mock 联动，
  // 保证「非 admin → FORBIDDEN」与「admin → 放行」两条分支各自可测
  getUserAuthStatus: mock(async () => {
    const session = (await mockGetSession({})) as { user?: { role?: string } } | null;
    return { banned: false, role: session?.user?.role ?? "user", roleEnabled: true };
  }),
}));

// adminList procedure 直查 @/db（legacy api_keys + better-auth apikey 双表合并，
// 各 ≤100 条倒序）——mock select 链需同时支持「直接 orderBy」与「where→orderBy」
let mockAdminRows: Array<Record<string, unknown>> = [];
const mockPluginRows: Array<Record<string, unknown>> = [];
let mockDbThrows = false;
// 前置声明：mockPageApiKeysForAdmin 的实现在求值时读取这两个变量
const mockLegacyTable = { createdAt: "legacy-created" };
const mockPluginTable = { createdAt: "plugin-created", configId: "configId" };
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: (table: unknown) => {
        const rows = table === mockPluginTable ? mockPluginRows : mockAdminRows;
        const terminal = async () => {
          if (mockDbThrows) throw new Error("db boom");
          return rows;
        };
        return {
          orderBy: () => ({ limit: terminal }),
          where: () => ({ orderBy: () => ({ limit: terminal }) }),
        };
      },
    }),
  },
}));
mock.module("@/db/schema/api-keys", () => ({ apiKeys: mockLegacyTable }));
mock.module("@/db/schema/api-key", () => ({ apikey: mockPluginTable }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const {
  listApiKeys,
  createApiKeyAction,
  revokeApiKeyAction,
  adminListApiKeys,
  adminRevokeApiKey,
  adminDeleteApiKey,
  adminRenewApiKey,
} = await import("./api-keys");

const isoDate = "2026-01-01T00:00:00.000Z";

/** DAL listApiKeysByUser 返回形状（Date 时间，含 keyHash 内部字段） */
const sampleKeyRow = {
  id: "key-1",
  userId: "u1",
  name: "生产环境",
  prefix: "otb_live_abcd",
  keyHash: "hash",
  lastUsedAt: null,
  expiresAt: null,
  status: "active" as const,
  createdVia: "manual" as const,
  createdAt: new Date(isoDate),
  revokedAt: null,
};

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockGetProfile.mockReset();
  mockListApiKeysByUser.mockReset();
  mockListPluginApiKeysByUser.mockReset();
  mockCreateApiKey.mockReset();
  mockRevokeApiKey.mockReset();
  mockDeleteRevokedApiKey.mockReset();
  mockRenewApiKeyExpiry.mockReset();
  mockRenewApiKeyExpiry.mockResolvedValue(false);
  mockGetApiKeyById.mockReset();
  mockInsertOperationLog.mockReset();
  mockAdminRows = [];
  // mockPageApiKeysForAdmin 的实现构造期注册、读取实时 mockAdminRows，无需重挂
  mockDbThrows = false;

  // 默认：普通用户 u1 已登录、档案有效、无 api-keys 特权
  mockGetSession.mockResolvedValue({ user: { id: "u1", role: "user" } });
  mockHasPermission.mockResolvedValue(false);
  mockGetProfile.mockResolvedValue({
    id: "u1",
    name: "Alice",
    email: "alice@example.com",
    banned: false,
    role: "user",
  });
  mockListApiKeysByUser.mockResolvedValue([]);
  mockListPluginApiKeysByUser.mockResolvedValue([]);
  mockCreateApiKey.mockResolvedValue({
    key: { ...sampleKeyRow },
    plaintext: "otb_live_abcdefghijklmnopqrstuvwxyz123456",
  });
  mockRevokeApiKey.mockResolvedValue(true);
  mockGetApiKeyById.mockResolvedValue(null);
  mockInsertOperationLog.mockResolvedValue(undefined);
});

describe("API Key Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("listApiKeys → serverClient.apiKeys.list", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const res = await listApiKeys();

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("UNAUTHORIZED");
      expect(mockListApiKeysByUser).not.toHaveBeenCalled();
    });

    it("登录后返回本人 Key 列表（DTO 无 keyHash/明文，时间 ISO）", async () => {
      mockListApiKeysByUser.mockResolvedValue([{ ...sampleKeyRow }]);

      const res = await listApiKeys();

      expect(res.ok).toBe(true);
      expect(mockListApiKeysByUser).toHaveBeenCalledWith("u1", {
        field: "createdAt",
        direction: "desc",
      });
      expect(res.data?.length).toBe(1);
      expect(res.data?.[0]).not.toHaveProperty("keyHash");
      expect(res.data?.[0]).not.toHaveProperty("plaintext");
      expect(res.data?.[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });

  describe("createApiKeyAction → serverClient.apiKeys.create", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const res = await createApiKeyAction({ name: "测试" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("UNAUTHORIZED");
      expect(mockCreateApiKey).not.toHaveBeenCalled();
    });

    it("登录后创建 Key 并返回明文一次", async () => {
      const res = await createApiKeyAction({ name: "生产环境" });

      expect(res.ok).toBe(true);
      expect(res.data?.plaintext.startsWith("otb_live_")).toBe(true);
      expect(res.data?.key.id).toBe("key-1");
      expect(mockCreateApiKey).toHaveBeenCalledWith({
        userId: "u1",
        name: "生产环境",
        createdVia: "manual",
      });
    });

    it("输入无效返回 BAD_REQUEST（契约校验接管，v2 语义）", async () => {
      const res = await createApiKeyAction({ name: "" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateApiKey).not.toHaveBeenCalled();
    });
  });

  describe("revokeApiKeyAction → serverClient.apiKeys.revoke", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const res = await revokeApiKeyAction({ id: "key-1" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("UNAUTHORIZED");
      expect(mockRevokeApiKey).not.toHaveBeenCalled();
    });

    it("无权限用户越权返回 NOT_FOUND（模糊，不触碰吊销）", async () => {
      mockGetApiKeyById.mockResolvedValue(null);

      const res = await revokeApiKeyAction({ id: "key-other" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("NOT_FOUND");
      expect(mockGetApiKeyById).toHaveBeenCalledWith("key-other", "u1");
      expect(mockRevokeApiKey).not.toHaveBeenCalled();
    });

    it("本人吊销成功并经审计中间件写入 REVOKE", async () => {
      mockGetApiKeyById.mockResolvedValue({ ...sampleKeyRow });

      const res = await revokeApiKeyAction({ id: "key-1" });

      expect(res.ok).toBe(true);
      // 本人路径带 actor：DAL 据此优先走官方 updateApiKey（A-48 单源）
      expect(mockRevokeApiKey).toHaveBeenCalledWith("key-1", "u1");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "u1",
          operationType: "apikey.revoke",
          targetId: "key-1",
        }),
      );
    });

    it("有 api-keys.revoke 权限可代吊销（跳过归属查询）", async () => {
      mockHasPermission.mockResolvedValue(true);

      const res = await revokeApiKeyAction({ id: "key-any" });

      expect(res.ok).toBe(true);
      expect(mockGetApiKeyById).not.toHaveBeenCalled();
      // 特权路径不带 actor（越权 Key 不该借官方端点的归属校验绕过）
      expect(mockRevokeApiKey).toHaveBeenCalledWith("key-any", undefined);
    });
  });

  describe("adminListApiKeys → serverClient.apiKeys.adminList（组合壳）", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const res = await adminListApiKeys({ page: 1, pageSize: 20 });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("UNAUTHORIZED");
    });

    it("无 api-keys.view 权限返回 FORBIDDEN", async () => {
      mockGetProfile.mockResolvedValue({ id: "u1", name: "Alice", email: null, banned: false, role: "user" });

      const res = await adminListApiKeys({ page: 1, pageSize: 20 });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("FORBIDDEN");
    });

    it("管理员返回 { items, total } 形状并透传归属信息（DTO 无 keyHash/明文）", async () => {
      mockHasPermission.mockResolvedValue(true);
      mockAdminRows = [
        {
          ...sampleKeyRow,
          id: "key-1",
          configId: "default",
          referenceId: "u2",
          createdBy: "u2",
          organizationId: null,
          organizationName: null,
          owner: { id: "u2", name: "张三", email: "alice@example.com" },
        },
        {
          ...sampleKeyRow,
          id: "key-2",
          name: "CI 部署",
          configId: "organization",
          referenceId: "org-9",
          createdBy: null,
          organizationId: "org-9",
          organizationName: "华东研发中心",
          owner: null,
        },
      ];

      const res = await adminListApiKeys({ page: 1, pageSize: 20 });

      expect(res.ok).toBe(true);
      expect(res.data?.total).toBe(2);
      expect(res.data?.items[0]).toMatchObject({
        id: "key-1",
        configId: "default",
        referenceId: "u2",
        owner: { id: "u2", name: "张三", email: "alice@example.com" },
        status: "active",
        createdVia: "manual",
      });
      expect(res.data?.items[1]).toMatchObject({
        id: "key-2",
        configId: "organization",
        organizationId: "org-9",
        organizationName: "华东研发中心",
        createdBy: null,
        owner: null,
      });
      expect(res.data?.items[0]).not.toHaveProperty("keyHash");
      expect(res.data?.items[0]).not.toHaveProperty("plaintext");
    });

    it("搜索命中归属人/组织名/创建人，未命中返回空集", async () => {
      mockHasPermission.mockResolvedValue(true);
      mockAdminRows = [
        {
          ...sampleKeyRow,
          id: "key-1",
          configId: "default",
          referenceId: "u2",
          createdBy: "u2",
          organizationId: null,
          organizationName: null,
          owner: { id: "u2", name: "张三", email: "zhangsan@example.com" },
        },
        {
          ...sampleKeyRow,
          id: "key-2",
          name: "CI 部署",
          configId: "organization",
          referenceId: "org-9",
          createdBy: "u3",
          organizationId: "org-9",
          organizationName: "华东研发中心",
          owner: { id: "u3", name: "李四", email: null },
        },
      ];

      const byOrg = await adminListApiKeys({ search: "华东" });
      expect(byOrg.ok).toBe(true);
      expect(byOrg.data?.items.map((item) => item.id)).toEqual(["key-2"]);

      const byCreator = await adminListApiKeys({ search: "李四" });
      expect(byCreator.data?.items.map((item) => item.id)).toEqual(["key-2"]);

      const byEmail = await adminListApiKeys({ search: "zhangsan@" });
      expect(byEmail.data?.items.map((item) => item.id)).toEqual(["key-1"]);

      const miss = await adminListApiKeys({ search: "不存在" });
      expect(miss.ok).toBe(true);
      expect(miss.data).toEqual({ items: [], total: 0, capped: false });
    });

    it("过滤后分页：total 为命中总数，page/pageSize 生效且非法值收敛", async () => {
      mockHasPermission.mockResolvedValue(true);
      mockAdminRows = Array.from({ length: 5 }, (_, index) => ({
        ...sampleKeyRow,
        id: `key-${index + 1}`,
        configId: "default",
        referenceId: "u2",
        createdBy: "u2",
        organizationId: null,
        organizationName: null,
        owner: { id: "u2", name: "张三", email: null },
      }));

      const secondPage = await adminListApiKeys({ page: 2, pageSize: 2, search: "张三" });
      expect(secondPage.data?.total).toBe(5);
      expect(secondPage.data?.items.map((item) => item.id)).toEqual(["key-3", "key-4"]);

      const invalid = await adminListApiKeys({ page: -1, pageSize: 999 });
      expect(invalid.data?.total).toBe(5);
      expect(invalid.data?.items).toHaveLength(5);
      expect(mockPageApiKeysForAdmin).toHaveBeenLastCalledWith({ page: 1, pageSize: 100, search: null });
    });

    it("查询异常返回 INTERNAL_ERROR", async () => {
      mockHasPermission.mockResolvedValue(true);
      mockDbThrows = true;

      const res = await adminListApiKeys({ page: 1, pageSize: 20 });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminRevokeApiKey（keep-internal：DAL 直调现状不回归）", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const res = await adminRevokeApiKey({ id: "key-1" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("UNAUTHORIZED");
    });

    it("非 admin 返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "u1", role: "user" } });
      mockGetProfile.mockResolvedValue({ id: "u1", name: "Alice", email: null, banned: false, role: "user" });

      const res = await adminRevokeApiKey({ id: "key-1" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("FORBIDDEN");
    });

    it("输入无效返回 VALIDATION_ERROR（keep-internal 保留旧语义）", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });

      const res = await adminRevokeApiKey({ id: "" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("VALIDATION_ERROR");
    });

    it("不存在/已吊销返回 NOT_FOUND 且不写审计", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
      mockRevokeApiKey.mockResolvedValue(false);

      const res = await adminRevokeApiKey({ id: "key-404" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("NOT_FOUND");
      expect(mockInsertOperationLog).not.toHaveBeenCalled();
    });

    it("管理员吊销成功并写入 apikey.revoke 审计", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin", name: "管理员" } });
      mockRevokeApiKey.mockResolvedValue(true);

      const res = await adminRevokeApiKey({ id: "key-1" });

      expect(res.ok).toBe(true);
      expect(mockRevokeApiKey).toHaveBeenCalledWith("key-1");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "admin-1",
          userName: "管理员",
          operationType: "apikey.revoke",
          targetResource: "apikey",
          targetId: "key-1",
        }),
      );
    });

    it("吊销异常返回 INTERNAL_ERROR", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
      mockRevokeApiKey.mockRejectedValue(new Error("boom"));

      const res = await adminRevokeApiKey({ id: "key-1" });

      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe("INTERNAL_ERROR");
    });
  });
});

describe("adminDeleteApiKey（#135：仅删已吊销）", () => {
  it("未登录时返回 UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const res = await adminDeleteApiKey({ id: "key-1" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("UNAUTHORIZED");
    expect(mockDeleteRevokedApiKey).not.toHaveBeenCalled();
  });
  it("id 非法时 VALIDATION_ERROR 且不触库（入参在 DAL 前收敛）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });

    const res = await adminDeleteApiKey({ id: "" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("VALIDATION_ERROR");
    expect(mockDeleteRevokedApiKey).not.toHaveBeenCalled();
  });

  it("未吊销/不存在时 NOT_FOUND 且不写审计（红线：active Key 不可删）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mockDeleteRevokedApiKey.mockResolvedValue(false);

    const res = await adminDeleteApiKey({ id: "key-active" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("NOT_FOUND");
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });

  it("管理员删除已吊销 Key 后写 apikey.delete 审计", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin", name: "管理员" } });
    mockDeleteRevokedApiKey.mockResolvedValue(true);

    const res = await adminDeleteApiKey({ id: "key-revoked" });

    expect(res.ok).toBe(true);
    expect(mockDeleteRevokedApiKey).toHaveBeenCalledWith("key-revoked");
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-1",
        operationType: "apikey.delete",
        targetResource: "apikey",
        targetId: "key-revoked",
      }),
    );
  });

  it("DAL 抛错归一 INTERNAL_ERROR", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mockDeleteRevokedApiKey.mockRejectedValue(new Error("boom"));

    const res = await adminDeleteApiKey({ id: "key-1" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("INTERNAL_ERROR");
  });
});

describe("adminRenewApiKey（#136：续期一年）", () => {
  it("未登录时返回 UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const res = await adminRenewApiKey({ id: "key-1" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("UNAUTHORIZED");
    expect(mockRenewApiKeyExpiry).not.toHaveBeenCalled();
  });
  it("id 非法时 VALIDATION_ERROR 且不触库（入参在 DAL 前收敛）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });

    const res = await adminRenewApiKey({ id: "" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("VALIDATION_ERROR");
    expect(mockRenewApiKeyExpiry).not.toHaveBeenCalled();
  });

  it("已吊销/不存在时 NOT_FOUND 且不写审计（红线：不可复活）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mockRenewApiKeyExpiry.mockResolvedValue(false);

    const res = await adminRenewApiKey({ id: "key-revoked" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("NOT_FOUND");
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });

  it("管理员续期成功写 apikey.renew 审计", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin", name: "管理员" } });
    mockRenewApiKeyExpiry.mockResolvedValue(true);

    const res = await adminRenewApiKey({ id: "key-active" });

    expect(res.ok).toBe(true);
    expect(mockRenewApiKeyExpiry).toHaveBeenCalledWith("key-active");
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-1",
        operationType: "apikey.renew",
        targetResource: "apikey",
        targetId: "key-active",
      }),
    );
  });

  it("DAL 抛错归一 INTERNAL_ERROR", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mockRenewApiKeyExpiry.mockRejectedValue(new Error("boom"));

    const res = await adminRenewApiKey({ id: "key-1" });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("INTERNAL_ERROR");
  });
});
