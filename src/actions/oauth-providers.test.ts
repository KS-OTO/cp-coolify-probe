/**
 * OAuth 提供方管理 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：写路径（create/update/delete）全部经 serverClient（真中间件链：
 * authMiddleware → auditWriteMiddleware → requirePermission → procedure
 * handler）执行，业务逻辑单源于 src/server/procedures/oauth.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约校验错误映射（BAD_REQUEST：必填/条件必填/https 白名单/角色目录）
 * - 入参形状映射（(id, input) → 契约 { id, ...input }）与结果包装（ActionResult）
 * - keep-internal adminListOAuthProviders / adminGetOAuthProviderByProviderId
 *   既有行为不回归（契约 DTO 为脱敏面，UI 需全量 clientId/角色配置）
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
    api: {
      getSession: mockWrappedGetSession,
      setUserPassword: mock(async () => ({ status: true })),
    },
    $context: Promise.resolve({ password: { hash: mock(async () => "mocked-salt:mocked-hash") } }),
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

// requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）——默认有效 admin
const mockGetProfile = mock(async () => ({
  banned: false,
  role: "admin",
  email: "admin@example.com",
  name: "Admin",
}));
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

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
mock.module("@/data/api-keys", () => ({ authenticateApiKey: mock(async () => null) }));

// 路由聚合装载全部域 procedure——db 直读链 mock 兜底（users.get 外部角色快照等）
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

const mockListOAuthProviders = mock(async () => []);
const mockGetOAuthProviderByProviderId = mock(async () => null);
const mockGetOAuthProviderById = mock(async () => null);
const mockCreateOAuthProvider = mock(async () => ({}));
const mockUpdateOAuthProvider = mock(async () => ({}));
const mockDeleteOAuthProvider = mock(async () => {});
const mockGetProviderDecisionConfig = mock(async () => null);
const mockGetPublicOAuthProviders = mock(async () => []);
mock.module("@/data/oauth-providers", () => ({
  listOAuthProviders: mockListOAuthProviders,
  getOAuthProviderByProviderId: mockGetOAuthProviderByProviderId,
  getOAuthProviderById: mockGetOAuthProviderById,
  createOAuthProvider: mockCreateOAuthProvider,
  updateOAuthProvider: mockUpdateOAuthProvider,
  deleteOAuthProvider: mockDeleteOAuthProvider,
  getProviderDecisionConfig: mockGetProviderDecisionConfig,
  getPublicOAuthProviders: mockGetPublicOAuthProviders,
}));

const mockGetRoleByName = mock(async () => ({ id: "r-normal", name: "normal-user", enabled: true }));
mock.module("@/data/roles", () => ({ getRoleByName: mockGetRoleByName }));

// keep-internal 函数守卫（薄壳路径不经此守卫，由 procedure requirePermission 接管）
const mockRequireAdmin = mock(async () => null);
mock.module("@/lib/auth/guards", () => ({ requireAdmin: mockRequireAdmin }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const {
  adminListOAuthProviders,
  adminGetOAuthProviderByProviderId,
  adminCreateOAuthProvider,
  adminUpdateOAuthProvider,
  adminDeleteOAuthProvider,
} = await import("./oauth-providers");

const isoDate = "2026-01-01T00:00:00.000Z";

/** 合法的创建输入（oidc 类型，机密客户端带 clientSecret） */
const validCreateInput = {
  providerId: "github",
  name: "GitHub",
  type: "oidc" as const,
  clientId: "client-id-123",
  clientSecret: "fixture-client-123",
  discoveryUrl: "https://auth.example.com/.well-known/openid-configuration",
  supportsRoles: false,
  roleClaim: "roles" as const,
  defaultLocalRole: "normal-user",
};

/** 契约默认值归一化后 procedure 传给 DAL 的创建入参（缺省字段补齐） */
const expectedCreateArgs = {
  providerId: "github",
  name: "GitHub",
  type: "oidc",
  clientId: "client-id-123",
  clientSecret: "fixture-client-123",
  discoveryUrl: "https://auth.example.com/.well-known/openid-configuration",
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  scopes: [],
  pkce: true,
  enabled: false,
  icon: null,
  sortOrder: 0,
  supportsRoles: false,
  roleClaim: "roles",
  defaultLocalRole: "normal-user",
  uniqueFields: ["email"],
  duplicatePolicy: "reject",
};

/** DAL 创建/更新返回的提供方行（procedure 出参经脱敏 DTO 转换） */
const providerRow = {
  id: "p-1",
  providerId: "github",
  name: "GitHub",
  type: "oidc" as const,
  clientId: "client-id-123",
  enabled: false,
  sortOrder: 0,
  icon: null,
};

/** 契约脱敏 DTO（clientIdMasked = 前 4 字符 + ***；secret 不回显） */
const maskedProviderOutput = {
  id: "p-1",
  providerId: "github",
  name: "GitHub",
  type: "oidc",
  clientIdMasked: "clie***",
  enabled: false,
  sortOrder: 0,
  icon: null,
};

/** keep-internal DAL DTO（全量字段；UI ProviderItem 依赖 clientId 与角色配置回填） */
const fullProviderDTO = {
  id: "github",
  providerId: "github",
  name: "GitHub",
  type: "oauth2" as const,
  clientId: "client-id-123",
  clientSecretMasked: "***",
  discoveryUrl: null,
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  scopes: ["openid"],
  pkce: true,
  enabled: true,
  icon: null,
  sortOrder: 0,
  supportsRoles: true,
  roleClaim: "roles" as const,
  defaultLocalRole: null,
  uniqueFields: ["email"],
  duplicatePolicy: "reject" as const,
  createdAt: new Date(isoDate),
  updatedAt: new Date(isoDate),
};

/** 存量提供方行（update 存在性校验用） */
const existingProviderRow = {
  id: "github",
  providerId: "github",
  name: "GitHub",
  type: "oauth2" as const,
  clientId: "client-id-123",
  enabled: true,
  sortOrder: 0,
  icon: null,
};

/** 存量判定配置（update 合并校验用：角色源、无默认角色） */
const roleSourceDecision = {
  supportsRoles: true,
  roleClaim: "roles" as const,
  defaultLocalRole: null,
  uniqueFields: ["email"],
  duplicatePolicy: "reject" as const,
};

/** 守卫失败结果（keep-internal 用） */
const forbidden = { ok: false, error: { code: "FORBIDDEN", message: "仅管理员可执行此操作" } };

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockGetProfile.mockReset();
  mockInsertOperationLog.mockReset();
  mockListOAuthProviders.mockReset();
  mockGetOAuthProviderByProviderId.mockReset();
  mockGetOAuthProviderById.mockReset();
  mockCreateOAuthProvider.mockReset();
  mockUpdateOAuthProvider.mockReset();
  mockDeleteOAuthProvider.mockReset();
  mockGetProviderDecisionConfig.mockReset();
  mockGetRoleByName.mockReset();
  mockRequireAdmin.mockReset();

  // 默认：管理员已登录且拥有全部权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockGetProfile.mockResolvedValue({
    banned: false,
    role: "admin",
    email: "admin@example.com",
    name: "Admin",
  });
  mockListOAuthProviders.mockResolvedValue([fullProviderDTO]);
  mockGetOAuthProviderByProviderId.mockResolvedValue(fullProviderDTO);
  mockGetOAuthProviderById.mockResolvedValue(existingProviderRow);
  mockCreateOAuthProvider.mockResolvedValue(providerRow);
  mockUpdateOAuthProvider.mockResolvedValue(providerRow);
  mockDeleteOAuthProvider.mockResolvedValue(undefined);
  mockGetProviderDecisionConfig.mockResolvedValue(roleSourceDecision);
  mockGetRoleByName.mockResolvedValue({ id: "r-normal", name: "normal-user", enabled: true });
  mockRequireAdmin.mockResolvedValue(null);
});

describe("oauth-providers Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminListOAuthProviders（keep-internal：契约 DTO 脱敏面，现状保留）", () => {
    it("守卫拒绝时原样返回，不查询 DAL", async () => {
      mockRequireAdmin.mockResolvedValue(forbidden);

      const result = await adminListOAuthProviders();

      expect(result).toEqual(forbidden);
      expect(mockListOAuthProviders).not.toHaveBeenCalled();
    });

    it("成功时 DAL 直调返回全量 DTO（clientId/角色配置供编辑表单回填）", async () => {
      const result = await adminListOAuthProviders();

      expect(result.ok).toBe(true);
      expect(result.data).toEqual([fullProviderDTO]);
      expect(mockListOAuthProviders).toHaveBeenCalledTimes(1);
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockListOAuthProviders.mockRejectedValue(new Error("db down"));

      const result = await adminListOAuthProviders();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminGetOAuthProviderByProviderId（薄壳：serverClient.oauth.getByProviderId）", () => {
    it("未登录 → UNAUTHORIZED（procedure 中间件链接管鉴权）", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminGetOAuthProviderByProviderId("github");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("提供方不存在返回 NOT_FOUND（契约模糊化）", async () => {
      mockGetOAuthProviderByProviderId.mockResolvedValue(null);

      const result = await adminGetOAuthProviderByProviderId("ghost");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("成功时经契约端点返回全量 DTO（clientId 全量 + supportsRoles 供规则页判定）", async () => {
      mockGetOAuthProviderByProviderId.mockResolvedValue(fullProviderDTO);
      const result = await adminGetOAuthProviderByProviderId("github");

      expect(result.ok).toBe(true);
      // handler 将 DAL Date 转为契约 ISO 字符串（z.iso.datetime()）
      expect(result.data).toEqual({
        ...fullProviderDTO,
        createdAt: isoDate,
        updatedAt: isoDate,
      });
      expect(mockGetOAuthProviderByProviderId).toHaveBeenCalledWith("github");
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockGetOAuthProviderByProviderId.mockRejectedValue(new Error("db down"));

      const result = await adminGetOAuthProviderByProviderId("github");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminCreateOAuthProvider → serverClient.oauth.create", () => {
    it("未登录时返回 UNAUTHORIZED，DAL 不落库", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminCreateOAuthProvider(validCreateInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
    });

    it("无权限（oauth.edit）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminCreateOAuthProvider(validCreateInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
    });

    it("缺少必填字段返回 BAD_REQUEST（契约校验接管）", async () => {
      const result = await adminCreateOAuthProvider({ name: "GitHub" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
    });

    it("roleClaim=none 无默认角色返回 BAD_REQUEST（契约条件必填，OCR-H1 语义）", async () => {
      const result = await adminCreateOAuthProvider({
        ...validCreateInput,
        roleClaim: "none",
        defaultLocalRole: undefined,
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
    });

    it("defaultLocalRole 不在角色目录返回 BAD_REQUEST（procedure 目录校验）", async () => {
      mockGetRoleByName.mockResolvedValueOnce(null);

      const result = await adminCreateOAuthProvider({
        ...validCreateInput,
        defaultLocalRole: "ghost-role",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
    });

    it("非 https 端点返回 BAD_REQUEST（契约 httpsUrlSchema 白名单）", async () => {
      const result = await adminCreateOAuthProvider({
        ...validCreateInput,
        discoveryUrl: "http://auth.example.com/.well-known/openid-configuration",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
    });

    it("成功时契约默认值归一化后调用 DAL，返回脱敏 DTO（secret 不回显）", async () => {
      const result = await adminCreateOAuthProvider(validCreateInput);

      expect(result.ok).toBe(true);
      expect(mockCreateOAuthProvider).toHaveBeenCalledWith(expectedCreateArgs);
      expect(result.data).toEqual(maskedProviderOutput);
    });

    it("PKCE/public client 无密钥时 DAL 入参 clientSecret 收敛为空串", async () => {
      const { clientSecret, ...withoutSecret } = validCreateInput;
      void clientSecret;

      const result = await adminCreateOAuthProvider(withoutSecret);

      expect(result.ok).toBe(true);
      const callArg = mockCreateOAuthProvider.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(callArg.clientSecret).toBe("");
    });

    it("DAL 抛 unique 错误映射 CONFLICT", async () => {
      mockCreateOAuthProvider.mockRejectedValue(new Error("duplicate key value violates unique constraint"));

      const result = await adminCreateOAuthProvider(validCreateInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("DAL 抛其他错误返回 INTERNAL_ERROR", async () => {
      mockCreateOAuthProvider.mockRejectedValue(new Error("db down"));

      const result = await adminCreateOAuthProvider(validCreateInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminUpdateOAuthProvider → serverClient.oauth.update", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminUpdateOAuthProvider("github", { name: "GitHub 登录" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
    });

    it("无权限（oauth.edit）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminUpdateOAuthProvider("github", { name: "GitHub 登录" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
    });

    it("id 为空返回 BAD_REQUEST（契约 id min(1)）", async () => {
      const result = await adminUpdateOAuthProvider("", { name: "GitHub 登录" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
    });

    it("提供方不存在返回 NOT_FOUND（procedure 存在性校验）", async () => {
      mockGetOAuthProviderById.mockResolvedValueOnce(null);

      const result = await adminUpdateOAuthProvider("ghost", { name: "幽灵源" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
    });

    it("关闭 supportsRoles 且无默认角色返回 BAD_REQUEST（合并判定配置校验）", async () => {
      const result = await adminUpdateOAuthProvider("github", { supportsRoles: false });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
    });

    it("defaultLocalRole 不在角色目录返回 BAD_REQUEST", async () => {
      mockGetRoleByName.mockResolvedValue(null);

      const result = await adminUpdateOAuthProvider("github", { defaultLocalRole: "ghost" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
    });

    it("成功时按 id 与更新字段调用 DAL，返回脱敏 DTO", async () => {
      const result = await adminUpdateOAuthProvider("github", { name: "GitHub 登录" });

      expect(result.ok).toBe(true);
      expect(mockUpdateOAuthProvider).toHaveBeenCalledWith("github", { name: "GitHub 登录" });
      expect(result.data).toEqual(maskedProviderOutput);
    });

    it("启停开关复用本壳：{ enabled } 部分更新与 REST toggle 同 DAL 效果", async () => {
      const result = await adminUpdateOAuthProvider("github", { enabled: false });

      expect(result.ok).toBe(true);
      expect(mockUpdateOAuthProvider).toHaveBeenCalledWith("github", { enabled: false });
    });

    it("无角色键入参跳过合并校验（无角色源存量配置不被无关编辑阻塞）", async () => {
      mockGetProviderDecisionConfig.mockResolvedValue({
        ...roleSourceDecision,
        supportsRoles: false,
        defaultLocalRole: "normal-user",
      });

      const result = await adminUpdateOAuthProvider("github", { name: "GitHub 登录" });

      expect(result.ok).toBe(true);
      expect(mockUpdateOAuthProvider).toHaveBeenCalledWith("github", { name: "GitHub 登录" });
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockUpdateOAuthProvider.mockRejectedValue(new Error("db down"));

      const result = await adminUpdateOAuthProvider("github", { name: "GitHub 登录" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminDeleteOAuthProvider → serverClient.oauth.delete", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminDeleteOAuthProvider("github");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockDeleteOAuthProvider).not.toHaveBeenCalled();
    });

    it("无权限（oauth.edit）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminDeleteOAuthProvider("github");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockDeleteOAuthProvider).not.toHaveBeenCalled();
    });

    it("id 为空返回 BAD_REQUEST", async () => {
      const result = await adminDeleteOAuthProvider("");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockDeleteOAuthProvider).not.toHaveBeenCalled();
    });

    it("提供方不存在返回 NOT_FOUND（语义收紧，不再假成功）", async () => {
      mockGetOAuthProviderById.mockResolvedValueOnce(null);

      const result = await adminDeleteOAuthProvider("ghost");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockDeleteOAuthProvider).not.toHaveBeenCalled();
    });

    it("成功时按 id 调用 DAL 并返回 { ok: true }，审计由中间件接管", async () => {
      const result = await adminDeleteOAuthProvider("github");

      expect(result).toEqual({ ok: true });
      expect(mockDeleteOAuthProvider).toHaveBeenCalledWith("github");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "admin-1",
          targetId: "github",
          operationType: expect.stringMatching(/delete$/i),
        }),
      );
    });

    it("DAL 抛错返回 INTERNAL_ERROR 并记录失败审计", async () => {
      mockDeleteOAuthProvider.mockRejectedValue(new Error("db down"));

      const result = await adminDeleteOAuthProvider("github");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(expect.objectContaining({ status: "error" }));
    });
  });
});
