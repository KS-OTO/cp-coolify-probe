/**
 * OAuth 角色规则 Server Actions 单元测试（W13-c 薄壳版，契约 v2.2 §4.1）
 *
 * 薄壳语义：list/upsert/sync 全部经 serverClient（真中间件链：authMiddleware →
 * auditWriteMiddleware → requirePermission → oauth.roles* handler）执行，业务
 * 逻辑单源于 src/server/procedures/oauth.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约校验错误映射（BAD_REQUEST：入参 schema/supportsRoles 拦截/角色目录）
 * - 入参透传（trim/幂等 upsert）与结果包装（ActionResult；Date → ISO 契约输出）
 * - keep-internal adminDeleteOAuthRoleRule 既有行为不回归（UI 契约为规则 id，
 *   契约 rolesDelete 以 providerId + externalRole 寻址，无法映射）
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

const mockGetOAuthProviderByProviderId = mock(async () => null);
const mockGetProviderDecisionConfig = mock(async () => null);
mock.module("@/data/oauth-providers", () => ({
  getOAuthProviderByProviderId: mockGetOAuthProviderByProviderId,
  getProviderDecisionConfig: mockGetProviderDecisionConfig,
}));

const mockListByProvider = mock(async () => []);
const mockUpsertRule = mock(async () => null);
const mockDeleteRule = mock(async () => 0);
const mockAggregateDiscoveredRoles = mock(async () => []);
mock.module("@/data/oauth-role-rules", () => ({
  listByProvider: mockListByProvider,
  upsertRule: mockUpsertRule,
  deleteRule: mockDeleteRule,
  aggregateDiscoveredRoles: mockAggregateDiscoveredRoles,
}));

const mockGetRoleByName = mock(async () => ({ id: "role-admin", name: "admin", enabled: true }));
mock.module("@/data/roles", () => ({ getRoleByName: mockGetRoleByName }));

const mockRecordAudit = mock(async () => undefined);
mock.module("@/lib/audit", () => ({ recordAudit: mockRecordAudit }));

// keep-internal delete 守卫（薄壳路径不经此守卫，由 procedure requirePermission 接管）
const mockRequireAdmin = mock(async () => null);
mock.module("@/lib/auth/guards", () => ({ requireAdmin: mockRequireAdmin }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const { adminListOAuthRoleRules, adminUpsertOAuthRoleRule, adminDeleteOAuthRoleRule, adminSyncOAuthRoles } =
  await import("./oauth-role-rules");

const isoDate = "2026-01-01T00:00:00.000Z";

/** 规则 DAL DTO fixture（Date 时间，procedure 出参转换为 ISO 契约 DTO） */
function ruleFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "rule-1",
    providerId: "casdoor",
    externalRole: "casdoor-admin",
    access: "allowed" as const,
    mappedRole: "admin",
    note: null,
    createdAt: new Date(isoDate),
    updatedAt: new Date(isoDate),
    ...overrides,
  };
}

/** 契约规则 DTO（toOAuthRoleRuleOutput：Date → ISO 字符串） */
const ruleContractOutput = {
  id: "rule-1",
  providerId: "casdoor",
  externalRole: "casdoor-admin",
  access: "allowed",
  mappedRole: "admin",
  note: null,
  createdAt: isoDate,
  updatedAt: isoDate,
};

/** 角色源判定配置（supportsRoles=true，可配置规则） */
const roleSourceDecision = {
  supportsRoles: true,
  roleClaim: "roles" as const,
  defaultLocalRole: null,
  uniqueFields: ["email"],
  duplicatePolicy: "reject" as const,
};

/** 合法的新增/更新入参（与页面表单提交形状一致） */
const validRuleInput = {
  providerId: "casdoor",
  externalRole: "casdoor-admin",
  access: "allowed" as const,
  mappedRole: "admin",
};

/** 守卫失败结果（keep-internal delete 用） */
const forbidden = { ok: false, error: { code: "FORBIDDEN", message: "仅管理员可执行此操作" } };

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockGetProfile.mockReset();
  mockInsertOperationLog.mockReset();
  mockGetOAuthProviderByProviderId.mockReset();
  mockGetProviderDecisionConfig.mockReset();
  mockListByProvider.mockReset();
  mockUpsertRule.mockReset();
  mockDeleteRule.mockReset();
  mockAggregateDiscoveredRoles.mockReset();
  mockGetRoleByName.mockReset();
  mockRecordAudit.mockReset();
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
  mockGetOAuthProviderByProviderId.mockResolvedValue({ providerId: "casdoor" });
  mockGetProviderDecisionConfig.mockResolvedValue(roleSourceDecision);
  mockListByProvider.mockResolvedValue([]);
  mockUpsertRule.mockResolvedValue(ruleFixture());
  mockDeleteRule.mockResolvedValue(1);
  mockAggregateDiscoveredRoles.mockResolvedValue([]);
  mockGetRoleByName.mockResolvedValue({ id: "role-admin", name: "admin", enabled: true });
  mockRecordAudit.mockResolvedValue(undefined);
  mockRequireAdmin.mockResolvedValue(null);
});

describe("adminListOAuthRoleRules → serverClient.oauth.rolesList", () => {
  it("未登录时返回 UNAUTHORIZED，不查询 DAL", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const result = await adminListOAuthRoleRules("casdoor");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockListByProvider).not.toHaveBeenCalled();
  });

  it("无权限（oauth.view）返回 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
    mockHasPermission.mockResolvedValue(false);

    const result = await adminListOAuthRoleRules("casdoor");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("FORBIDDEN");
    expect(mockListByProvider).not.toHaveBeenCalled();
  });

  it("provider 不存在返回 NOT_FOUND，不查询规则（OCR-M1，不掩蔽用户错误）", async () => {
    mockGetProviderDecisionConfig.mockResolvedValueOnce(null);

    const result = await adminListOAuthRoleRules("ghost");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("NOT_FOUND");
    expect(mockListByProvider).not.toHaveBeenCalled();
  });

  it("成功时返回契约规则 DTO（Date → ISO 字符串，与页面 RoleRuleItem 一致）", async () => {
    mockListByProvider.mockResolvedValue([ruleFixture()]);

    const result = await adminListOAuthRoleRules("casdoor");

    expect(result.ok).toBe(true);
    expect(result.data).toEqual([ruleContractOutput]);
    expect(mockListByProvider).toHaveBeenCalledWith("casdoor");
  });

  it("DAL 抛错返回 INTERNAL_ERROR", async () => {
    mockListByProvider.mockRejectedValue(new Error("db down"));

    const result = await adminListOAuthRoleRules("casdoor");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});

describe("adminUpsertOAuthRoleRule → serverClient.oauth.rolesUpsert", () => {
  it("未登录时返回 UNAUTHORIZED，不落库", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const result = await adminUpsertOAuthRoleRule(validRuleInput);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("无权限（oauth.edit）返回 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
    mockHasPermission.mockResolvedValue(false);

    const result = await adminUpsertOAuthRoleRule(validRuleInput);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("FORBIDDEN");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("缺 providerId 返回 BAD_REQUEST（契约校验接管）", async () => {
    const result = await adminUpsertOAuthRoleRule({ ...validRuleInput, providerId: "" });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("BAD_REQUEST");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("access 不在枚举内返回 BAD_REQUEST", async () => {
    const result = await adminUpsertOAuthRoleRule({ ...validRuleInput, access: "grant" });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("BAD_REQUEST");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("note 超长返回 BAD_REQUEST（契约 note ≤200）", async () => {
    const result = await adminUpsertOAuthRoleRule({ ...validRuleInput, note: "x".repeat(201) });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("BAD_REQUEST");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("provider 不存在返回 NOT_FOUND", async () => {
    mockGetProviderDecisionConfig.mockResolvedValueOnce(null);

    const result = await adminUpsertOAuthRoleRule(validRuleInput);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("NOT_FOUND");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("非角色源（supportsRoles=false）返回 BAD_REQUEST（原 ROLE_RULES_NOT_SUPPORTED 收敛契约码）", async () => {
    mockGetProviderDecisionConfig.mockResolvedValueOnce({
      ...roleSourceDecision,
      supportsRoles: false,
    });

    const result = await adminUpsertOAuthRoleRule(validRuleInput);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("BAD_REQUEST");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("mappedRole 不在角色目录返回 BAD_REQUEST（精确匹配）", async () => {
    mockGetRoleByName.mockResolvedValueOnce(null);

    const result = await adminUpsertOAuthRoleRule({ ...validRuleInput, mappedRole: "ghost" });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("BAD_REQUEST");
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("成功时透传入参（externalRole 由契约 trim）并返回契约 DTO，note 缺省收敛 null", async () => {
    const result = await adminUpsertOAuthRoleRule({
      providerId: "casdoor",
      externalRole: "  casdoor-paid  ",
      access: "allowed",
      mappedRole: "paid-user",
    });

    expect(result.ok).toBe(true);
    expect(mockUpsertRule).toHaveBeenCalledWith({
      providerId: "casdoor",
      externalRole: "casdoor-paid",
      access: "allowed",
      mappedRole: "paid-user",
      note: null,
    });
    expect(result.data).toEqual(ruleContractOutput);
  });

  it("DAL unique 冲突映射 CONFLICT", async () => {
    mockUpsertRule.mockRejectedValue(new Error("duplicate key value violates unique constraint"));

    const result = await adminUpsertOAuthRoleRule(validRuleInput);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("CONFLICT");
  });

  it("DAL 抛其他错误返回 INTERNAL_ERROR", async () => {
    mockUpsertRule.mockRejectedValue(new Error("db down"));

    const result = await adminUpsertOAuthRoleRule(validRuleInput);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});

describe("adminDeleteOAuthRoleRule（keep-internal：UI 契约为规则 id，现状保留）", () => {
  it("守卫拒绝时原样返回，不删除", async () => {
    mockRequireAdmin.mockResolvedValue(forbidden);

    const result = await adminDeleteOAuthRoleRule("rule-1");

    expect(result).toEqual(forbidden);
    expect(mockDeleteRule).not.toHaveBeenCalled();
  });

  it("id 为空返回 VALIDATION_ERROR", async () => {
    const result = await adminDeleteOAuthRoleRule("");

    expect(result).toEqual({ ok: false, error: { code: "VALIDATION_ERROR", message: "无效的规则 ID" } });
    expect(mockDeleteRule).not.toHaveBeenCalled();
  });

  it("成功时按 id 删除并写 DELETE 审计", async () => {
    const result = await adminDeleteOAuthRoleRule("rule-1");

    expect(result).toEqual({ ok: true });
    expect(mockDeleteRule).toHaveBeenCalledWith("rule-1");
    expect(mockRecordAudit).toHaveBeenCalledWith("DELETE", "oauth-role-rule", "rule-1", "删除 OAuth 角色规则");
  });

  it("affected=0 返回 NOT_FOUND 且不写审计（避免假成功污染审计）", async () => {
    mockDeleteRule.mockResolvedValue(0);

    const result = await adminDeleteOAuthRoleRule("ghost-rule");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("NOT_FOUND");
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it("DAL 抛错返回 INTERNAL_ERROR 且不写审计", async () => {
    mockDeleteRule.mockRejectedValue(new Error("db down"));

    const result = await adminDeleteOAuthRoleRule("rule-1");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });
});

describe("adminSyncOAuthRoles → serverClient.oauth.rolesSync", () => {
  it("未登录时返回 UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const result = await adminSyncOAuthRoles("casdoor");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockAggregateDiscoveredRoles).not.toHaveBeenCalled();
  });

  it("无权限（oauth.edit）返回 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
    mockHasPermission.mockResolvedValue(false);

    const result = await adminSyncOAuthRoles("casdoor");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("FORBIDDEN");
    expect(mockAggregateDiscoveredRoles).not.toHaveBeenCalled();
  });

  it("provider 不存在返回 NOT_FOUND", async () => {
    mockGetProviderDecisionConfig.mockResolvedValueOnce(null);

    const result = await adminSyncOAuthRoles("ghost");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("NOT_FOUND");
    expect(mockAggregateDiscoveredRoles).not.toHaveBeenCalled();
  });

  it("成功时返回清单四元组（只聚合不写规则——红线 7）", async () => {
    mockAggregateDiscoveredRoles.mockResolvedValue(["casdoor-admin", "casdoor-user"]);
    mockListByProvider.mockResolvedValue([ruleFixture()]);

    const result = await adminSyncOAuthRoles("casdoor");

    expect(result.ok).toBe(true);
    expect(result.data).toEqual({
      providerId: "casdoor",
      discoveredRoles: ["casdoor-admin", "casdoor-user"],
      configuredRoles: ["casdoor-admin"],
      unconfiguredRoles: ["casdoor-user"],
    });
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("DAL 抛错返回 INTERNAL_ERROR", async () => {
    mockAggregateDiscoveredRoles.mockRejectedValue(new Error("db down"));

    const result = await adminSyncOAuthRoles("casdoor");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});
