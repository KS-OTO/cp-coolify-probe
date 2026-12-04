/**
 * OAuth Providers oRPC Procedure 测试（契约 §7.2.4）
 *
 * - 认证：未登录 → 401
 * - 权限：view/edit 均为 Admin 专属（S1 收紧）→ user 角色 403
 * - publicList 公开端点：未登录也可访问
 * - 行为：clientId 脱敏（前 4 + ***）、secret 只写不回显、
 *   create 默认值归一化、update clientSecret 留空=不变
 * - v2.2 角色能力：default_local_role 目录校验、合并判定配置后的条件必填
 * - v2.2 角色规则（§4.1）：list/sync/upsert/delete 全链路、非角色源拒绝、
 *   sync 只读不写规则（红线 7）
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

const mockListOAuthProviders = mock(async () => []);
const mockCreateOAuthProvider = mock(async () => null);
const mockUpdateOAuthProvider = mock(async () => null);
const mockGetOAuthProviderById = mock(async () => null);
const mockDeleteOAuthProvider = mock(async () => true);
const mockGetPublicOAuthProviders = mock(async () => []);
const mockGetProviderDecisionConfig = mock(async () => null);
mock.module("@/data/oauth-providers", () => ({
  listOAuthProviders: mockListOAuthProviders,
  createOAuthProvider: mockCreateOAuthProvider,
  updateOAuthProvider: mockUpdateOAuthProvider,
  getOAuthProviderById: mockGetOAuthProviderById,
  deleteOAuthProvider: mockDeleteOAuthProvider,
  getPublicOAuthProviders: mockGetPublicOAuthProviders,
  getProviderDecisionConfig: mockGetProviderDecisionConfig,
}));

const mockGetRoleByName = mock(async () => null);
mock.module("@/data/roles", () => ({
  getRoleByName: mockGetRoleByName,
}));

const mockListByProvider = mock(async () => []);
const mockAggregateDiscoveredRoles = mock(async () => []);
const mockUpsertRule = mock(async () => null);
const mockDeleteRule = mock(async () => {});
mock.module("@/data/oauth-role-rules", () => ({
  listByProvider: mockListByProvider,
  aggregateDiscoveredRoles: mockAggregateDiscoveredRoles,
  upsertRule: mockUpsertRule,
  deleteRule: mockDeleteRule,
}));

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const { call } = await import("@orpc/server");
const { oauth } = await import("./oauth");

// ─── 测试数据与工具 ──────────────────────────────────

const sampleProvider = {
  id: "p1",
  providerId: "google",
  name: "Google",
  type: "oidc" as const,
  clientId: "client-id-1234",
  enabled: true,
  sortOrder: 1,
  icon: "network",
};

function sessionUser(role: string) {
  sessionSeq += 1;
  return { id: `u${sessionSeq}`, email: "alice@example.com", name: "Alice", role };
}

/** 会话用户 id 逐次递增：中间件按 userId 限流（100 req/min），固定 id 会让
 *  用例数较多时撞上限流产生假失败。 */
let sessionSeq = 0;

const sampleRule = {
  id: "rule-1",
  providerId: "casdoor",
  externalRole: "staff",
  access: "allowed" as const,
  mappedRole: "normal-user",
  note: null,
  createdAt: new Date("2026-07-01T00:00:00.000Z"),
  updatedAt: new Date("2026-07-02T00:00:00.000Z"),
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

async function callProc(proc: unknown, input: unknown, role: string | null) {
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["oauth", "list"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockListOAuthProviders.mockReset();
  mockCreateOAuthProvider.mockReset();
  mockUpdateOAuthProvider.mockReset();
  mockGetOAuthProviderById.mockReset();
  mockDeleteOAuthProvider.mockReset();
  mockGetPublicOAuthProviders.mockReset();
  mockGetProviderDecisionConfig.mockReset();
  mockGetRoleByName.mockReset();
  mockListByProvider.mockReset();
  mockAggregateDiscoveredRoles.mockReset();
  mockUpsertRule.mockReset();
  mockDeleteRule.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListOAuthProviders.mockResolvedValue([]);
  mockCreateOAuthProvider.mockResolvedValue(null);
  mockUpdateOAuthProvider.mockResolvedValue(null);
  mockGetOAuthProviderById.mockResolvedValue(null);
  mockDeleteOAuthProvider.mockResolvedValue(true);
  mockGetPublicOAuthProviders.mockResolvedValue([]);
  mockGetProviderDecisionConfig.mockResolvedValue({
    supportsRoles: true,
    defaultLocalRole: null,
    uniqueFields: ["email"],
    duplicatePolicy: "reject",
  });
  mockGetRoleByName.mockResolvedValue({ id: "r1", name: "normal-user", enabled: true });
  mockListByProvider.mockResolvedValue([]);
  mockAggregateDiscoveredRoles.mockResolvedValue([]);
  mockUpsertRule.mockResolvedValue(null);
  mockDeleteRule.mockResolvedValue(undefined);
});

describe("oauth.list", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(oauth.list, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧：oauth.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockListOAuthProviders.mockResolvedValue([sampleProvider]);

    await expect(callProc(oauth.list, undefined, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockListOAuthProviders).not.toHaveBeenCalled();
  });

  it("admin 可访问（oauth.view），clientId 脱敏为前 4 + ***", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListOAuthProviders.mockResolvedValue([sampleProvider]);

    const out = await callProc(oauth.list, undefined, "admin");
    expect(out[0]).toMatchObject({ id: "p1", clientIdMasked: "clie***" });
    expect(Object.keys(out[0])).not.toContain("clientSecret");
    expect(Object.keys(out[0])).not.toContain("clientId");
  });
});

describe("oauth.create（Admin 专属）", () => {
  it("user 角色 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(
      callProc(
        oauth.create,
        { providerId: "github", name: "GitHub", type: "oauth2", clientId: "c1", supportsRoles: true },
        "user",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("admin 创建成功：默认值归一化（pkce=true、enabled=false、scopes=[]）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockCreateOAuthProvider.mockResolvedValue(sampleProvider);

    const out = await callProc(
      oauth.create,
      { providerId: "google", name: "Google", type: "oidc", clientId: "c1", supportsRoles: true },
      "admin",
    );
    const arg = mockCreateOAuthProvider.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg).toMatchObject({
      providerId: "google",
      clientId: "c1",
      supportsRoles: true,
      pkce: true,
      enabled: false,
      scopes: [],
      sortOrder: 0,
    });
    expect(out).toMatchObject({ id: "p1", clientIdMasked: "clie***" });
  });

  it("URL 字段仅接受 https 并小写化 host（L2 协议白名单）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockCreateOAuthProvider.mockResolvedValue(sampleProvider);

    // http / 非 http(s) 协议（javascript: 等）→ 契约校验拒绝（DAL 不可达）
    await expect(
      callProc(
        oauth.create,
        {
          providerId: "okta",
          name: "Okta",
          type: "oidc",
          clientId: "c1",
          supportsRoles: true,
          discoveryUrl: "http://okta.internal/.well-known/openid-configuration",
        },
        "admin",
      ),
    ).rejects.toThrow();
    expect(mockCreateOAuthProvider).not.toHaveBeenCalled();

    await expect(
      callProc(
        oauth.create,
        {
          providerId: "okta",
          name: "Okta",
          type: "oidc",
          clientId: "c1",
          supportsRoles: true,
          discoveryUrl: "javascript:alert(1)",
        },
        "admin",
      ),
    ).rejects.toThrow();
    expect(mockCreateOAuthProvider).not.toHaveBeenCalled();

    // https + host 大小写混合 → 归一化为小写 host 透传 DAL
    const out = await callProc(
      oauth.create,
      {
        providerId: "okta",
        name: "Okta",
        type: "oidc",
        clientId: "c1",
        supportsRoles: true,
        discoveryUrl: "https://IDP.EXAMPLE.COM/.well-known/openid-configuration",
      },
      "admin",
    );
    expect(out).toMatchObject({ id: "p1" });
    const arg = mockCreateOAuthProvider.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.discoveryUrl).toBe("https://idp.example.com/.well-known/openid-configuration");
  });

  it("providerId 唯一冲突 → 409 CONFLICT", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockCreateOAuthProvider.mockRejectedValue(new Error("duplicate key value violates unique"));

    await expect(
      callProc(
        oauth.create,
        { providerId: "google", name: "Google", type: "oidc", clientId: "c1", supportsRoles: true },
        "admin",
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("oauth.update（Admin 专属）", () => {
  it("提供方不存在 → 404", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetOAuthProviderById.mockResolvedValue(null);

    await expect(callProc(oauth.update, { id: "p9", name: "X" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("clientSecret 留空 = 不变（不进 updates）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockUpdateOAuthProvider.mockResolvedValue(sampleProvider);

    await callProc(oauth.update, { id: "p1", name: "New Name", clientSecret: "" }, "admin");
    const arg = mockUpdateOAuthProvider.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(arg).toMatchObject({ name: "New Name" });
    expect(arg).not.toHaveProperty("clientSecret");
  });

  it("clientSecret 非空才更新；无更新字段直接返回现有", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockUpdateOAuthProvider.mockResolvedValue(sampleProvider);

    await callProc(oauth.update, { id: "p1", clientSecret: "new-secret" }, "admin");
    expect(mockUpdateOAuthProvider.mock.calls[0]?.[1]).toMatchObject({ clientSecret: "new-secret" });

    const out = await callProc(oauth.update, { id: "p1" }, "admin");
    expect(mockUpdateOAuthProvider).toHaveBeenCalledTimes(1); // 第二次未调用
    expect(out).toMatchObject({ id: "p1" });
  });
});

describe("oauth.delete / toggle（Admin 专属）", () => {
  it("user 角色 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(oauth.delete, { id: "p1" }, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("admin delete 成功且无响应体；不存在 → 404", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);

    await expect(callProc(oauth.delete, { id: "p1" }, "admin")).resolves.toBeUndefined();

    mockGetOAuthProviderById.mockResolvedValue(null);
    await expect(callProc(oauth.delete, { id: "p9" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("toggle 透传 enabled 并返回更新后 DTO", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockUpdateOAuthProvider.mockResolvedValue({ ...sampleProvider, enabled: false });

    const out = await callProc(oauth.toggle, { id: "p1", enabled: false }, "admin");
    expect(mockUpdateOAuthProvider).toHaveBeenCalledWith("p1", { enabled: false });
    expect(out).toMatchObject({ enabled: false });
  });
});

describe("oauth.publicList（公开端点）", () => {
  it("未登录也可访问，仅投影 id/name/icon", async () => {
    mockGetPublicOAuthProviders.mockResolvedValue([{ providerId: "google", name: "Google", icon: "network" }]);

    const out = await callProc(oauth.publicList, undefined, null);
    expect(out).toEqual([{ id: "google", name: "Google", icon: "network" }]);
  });

  it("已登录同样可访问", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetPublicOAuthProviders.mockResolvedValue([]);

    await expect(callProc(oauth.publicList, undefined, "user")).resolves.toEqual([]);
  });
});

/** 管理员登录辅助：会话 + profile 均为 admin */
function asAdmin() {
  mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
  mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
}

const createInput = {
  providerId: "google",
  name: "Google",
  type: "oidc" as const,
  clientId: "c1",
  supportsRoles: true,
};

describe("oauth.create 默认本地角色目录校验（v2.2 §2.3）", () => {
  it("defaultLocalRole 不在角色目录 → 400 且不落库", async () => {
    asAdmin();
    mockGetRoleByName.mockResolvedValue(null);

    await expect(
      callProc(oauth.create, { ...createInput, defaultLocalRole: "ghost-role" }, "admin"),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "默认本地角色不存在于角色目录",
    });
    expect(mockCreateOAuthProvider).not.toHaveBeenCalled();
  });

  it("defaultLocalRole 命中角色目录 → 透传 DAL 创建成功", async () => {
    asAdmin();
    mockCreateOAuthProvider.mockResolvedValue(sampleProvider);

    const out = await callProc(oauth.create, { ...createInput, defaultLocalRole: "normal-user" }, "admin");
    expect(mockGetRoleByName).toHaveBeenCalledWith("normal-user");
    expect(mockCreateOAuthProvider.mock.calls[0]?.[0]).toMatchObject({
      defaultLocalRole: "normal-user",
    });
    expect(out).toMatchObject({ id: "p1", clientIdMasked: "clie***" });
  });

  it("DAL 非唯一约束错误原样上抛（不误判为 409）", async () => {
    asAdmin();
    mockCreateOAuthProvider.mockRejectedValue(new Error("connect ECONNREFUSED"));

    await expect(callProc(oauth.create, createInput, "admin")).rejects.toThrow("connect ECONNREFUSED");
  });
});

describe("oauth.update 合并判定配置后的角色校验（v2.2 P1-5 / OCR-M1）", () => {
  it("存量 supportsRoles=true，改为 false 且无默认角色 → 400 且不更新", async () => {
    asAdmin();
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);

    await expect(callProc(oauth.update, { id: "p1", supportsRoles: false }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "不支持角色的源必须配置默认本地角色（defaultLocalRole）",
    });
    expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
  });

  it("存量判定配置缺失时按无角色源兜底 → 400", async () => {
    asAdmin();
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockGetProviderDecisionConfig.mockResolvedValue(null);

    await expect(callProc(oauth.update, { id: "p1", roleClaim: "none" }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("defaultLocalRole 不在角色目录 → 400", async () => {
    asAdmin();
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockGetRoleByName.mockResolvedValue(null);

    await expect(callProc(oauth.update, { id: "p1", defaultLocalRole: "ghost-role" }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "默认本地角色不存在于角色目录",
    });
    expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
  });

  it("角色字段校验通过后透传更新（defaultLocalRole 在目录）", async () => {
    asAdmin();
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockUpdateOAuthProvider.mockResolvedValue(sampleProvider);

    const out = await callProc(
      oauth.update,
      { id: "p1", defaultLocalRole: "normal-user", roleClaim: "roles" },
      "admin",
    );
    expect(mockGetRoleByName).toHaveBeenCalledWith("normal-user");
    expect(mockUpdateOAuthProvider.mock.calls[0]?.[1]).toMatchObject({
      defaultLocalRole: "normal-user",
      roleClaim: "roles",
    });
    expect(out).toMatchObject({ id: "p1" });
  });

  it("非角色字段更新不触发判定配置查询（OCR-M1）", async () => {
    asAdmin();
    mockGetOAuthProviderById.mockResolvedValue(sampleProvider);
    mockUpdateOAuthProvider.mockResolvedValue(sampleProvider);

    await callProc(oauth.update, { id: "p1", name: "Renamed" }, "admin");
    expect(mockGetProviderDecisionConfig).not.toHaveBeenCalled();
  });
});

describe("oauth.toggle（Admin 专属）", () => {
  it("提供方不存在 → 404", async () => {
    asAdmin();
    mockGetOAuthProviderById.mockResolvedValue(null);

    await expect(callProc(oauth.toggle, { id: "p9", enabled: true }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(mockUpdateOAuthProvider).not.toHaveBeenCalled();
  });
});

describe("oauth.rolesList（oauth.view，Admin 专属）", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(oauth.rolesList, { providerId: "casdoor" }, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(mockListByProvider).not.toHaveBeenCalled();
  });

  it("user 角色 → 403 且不读规则", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(oauth.rolesList, { providerId: "casdoor" }, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockListByProvider).not.toHaveBeenCalled();
  });

  it("提供方不存在 → 404（模糊提示）", async () => {
    asAdmin();
    mockGetProviderDecisionConfig.mockResolvedValue(null);

    await expect(callProc(oauth.rolesList, { providerId: "ghost" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "提供方不存在",
    });
    expect(mockListByProvider).not.toHaveBeenCalled();
  });

  it("admin 列出规则：时间字段序列化为 ISO 字符串", async () => {
    asAdmin();
    mockListByProvider.mockResolvedValue([sampleRule]);

    const out = await callProc(oauth.rolesList, { providerId: "casdoor" }, "admin");
    expect(mockListByProvider).toHaveBeenCalledWith("casdoor");
    expect(out).toEqual([
      {
        id: "rule-1",
        providerId: "casdoor",
        externalRole: "staff",
        access: "allowed",
        mappedRole: "normal-user",
        note: null,
        createdAt: "2026-07-01T00:00:00.000Z",
        updatedAt: "2026-07-02T00:00:00.000Z",
      },
    ]);
  });
});

describe("oauth.rolesSync（oauth.edit，Admin 专属）", () => {
  it("user 角色 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(oauth.rolesSync, { providerId: "casdoor" }, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("仅返回清单不写规则：已发现角色按已配置规则拆分", async () => {
    asAdmin();
    mockListByProvider.mockResolvedValue([sampleRule]);
    mockAggregateDiscoveredRoles.mockResolvedValue(["staff", "auditor", "staff"]);

    const out = await callProc(oauth.rolesSync, { providerId: "casdoor" }, "admin");
    expect(out).toEqual({
      providerId: "casdoor",
      discoveredRoles: ["staff", "auditor", "staff"],
      configuredRoles: ["staff"],
      unconfiguredRoles: ["auditor"],
    });
    // 红线 7：sync 不自动落库
    expect(mockUpsertRule).not.toHaveBeenCalled();
    expect(mockDeleteRule).not.toHaveBeenCalled();
  });

  it("提供方不存在 → 404", async () => {
    asAdmin();
    mockGetProviderDecisionConfig.mockResolvedValue(null);

    await expect(callProc(oauth.rolesSync, { providerId: "ghost" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("oauth.rolesUpsert（oauth.edit，Admin 专属）", () => {
  const upsertInput = {
    providerId: "casdoor",
    externalRole: "staff",
    access: "allowed" as const,
    mappedRole: "normal-user",
  };

  it("非角色源（supportsRoles=false）→ 400 且不写规则", async () => {
    asAdmin();
    mockGetProviderDecisionConfig.mockResolvedValue({
      supportsRoles: false,
      defaultLocalRole: "normal-user",
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
    });

    await expect(callProc(oauth.rolesUpsert, upsertInput, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "该提供方不支持角色规则",
    });
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("映射角色不在角色目录 → 400 且不写规则", async () => {
    asAdmin();
    mockGetRoleByName.mockResolvedValue(null);

    await expect(callProc(oauth.rolesUpsert, upsertInput, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "映射角色不存在于角色目录",
    });
    expect(mockUpsertRule).not.toHaveBeenCalled();
  });

  it("admin 新建规则成功：note 缺省为 null，时间字段 ISO 序列化", async () => {
    asAdmin();
    mockUpsertRule.mockResolvedValue(sampleRule);

    const out = await callProc(oauth.rolesUpsert, upsertInput, "admin");
    expect(mockUpsertRule).toHaveBeenCalledWith({
      providerId: "casdoor",
      externalRole: "staff",
      access: "allowed",
      mappedRole: "normal-user",
      note: null,
    });
    expect(out).toMatchObject({ id: "rule-1", createdAt: "2026-07-01T00:00:00.000Z" });
  });

  it("规则唯一冲突 → 409 CONFLICT", async () => {
    asAdmin();
    mockUpsertRule.mockRejectedValue(new Error("duplicate key violates unique constraint"));

    await expect(callProc(oauth.rolesUpsert, upsertInput, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "规则已存在",
    });
  });

  it("DAL 非唯一约束错误原样上抛", async () => {
    asAdmin();
    mockUpsertRule.mockRejectedValue(new Error("connect ECONNREFUSED"));

    await expect(callProc(oauth.rolesUpsert, upsertInput, "admin")).rejects.toThrow("connect ECONNREFUSED");
  });
});

describe("oauth.rolesDelete（oauth.edit，Admin 专属）", () => {
  it("user 角色 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(
      callProc(oauth.rolesDelete, { providerId: "casdoor", externalRole: "staff" }, "user"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("外部角色无对应规则 → 404 且不删除", async () => {
    asAdmin();
    mockListByProvider.mockResolvedValue([]);

    await expect(
      callProc(oauth.rolesDelete, { providerId: "casdoor", externalRole: "staff" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "规则不存在" });
    expect(mockDeleteRule).not.toHaveBeenCalled();
  });

  it("admin 删除规则：按规则 ID 落库且无响应体", async () => {
    asAdmin();
    mockListByProvider.mockResolvedValue([{ ...sampleRule, externalRole: "auditor", id: "rule-2" }, sampleRule]);

    await expect(
      callProc(oauth.rolesDelete, { providerId: "casdoor", externalRole: "staff" }, "admin"),
    ).resolves.toBeUndefined();
    expect(mockDeleteRule).toHaveBeenCalledWith("rule-1");
  });
});
