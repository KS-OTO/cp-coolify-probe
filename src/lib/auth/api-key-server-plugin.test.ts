/**
 * api-key 服务端插件与统一验证器测试（A-14 / A-15 / A-26 / A-48）。
 *
 * 覆盖：
 * - 插件配置：双配置档位 + per-Key 限流落库参数 + 签发期权限子集钩子 + metadata 开关
 * - `verifyApiKeyForRequest`：configId 分派（user / organization）、被封禁与注销用户拒绝、
 *   组织不存在 / 归属人非成员拒绝（错误码可区分）、过期 / 禁用 / 限流确定性拒绝、
 *   legacy 双读回退（A-26）、权限子集二次收敛（A-15）
 * - `revokeApiKeysForUser` / `ForOrganization` / `ForMemberRemoval`（A-48 级联出口）
 * - 纯函数：`keyAllowsPermission` / `toApiKeyStatements` / `listAssignablePermissionPoints`
 *
 * @remarks 通过 mock.module 隔离 `@better-auth/api-key`、`@/lib/auth`、`@/data/*`，
 * 仅断言外部行为；mock 必须在被测模块静态导入前声明（bun 测试加载边界）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

/** 捕获 apiKey() 工厂入参（配置断言用） */
const captured: unknown[] = [];
mock.module("@better-auth/api-key", () => ({
  apiKey: (opts: unknown) => {
    captured.push(opts);
    return { id: "api-key", captured: opts };
  },
}));

const mockVerifyApiKey = mock(async (): Promise<unknown> => null);
const mockUpdateApiKey = mock(async (): Promise<unknown> => ({ id: "k1" }));
mock.module("@/lib/auth", () => ({
  auth: { api: { verifyApiKey: mockVerifyApiKey, updateApiKey: mockUpdateApiKey } },
}));

const mockGetProfile = mock(async (_userId: string): Promise<unknown> => null);
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

const mockSetApiKeyCreatedBy = mock(async (_id: string, _userId: string) => true);
mock.module("@/data/api-keys-admin", () => ({ setApiKeyCreatedBy: mockSetApiKeyCreatedBy }));

const mockAuthenticateApiKey = mock(async (_key: string): Promise<unknown> => null);
const mockResolveOrganizationActor = mock(async (): Promise<unknown> => null);
const mockResolveCreatorPoints = mock(async (): Promise<string[]> => []);
const mockListPluginApiKeyIds = mock(async (): Promise<string[]> => []);
const mockDisablePluginApiKeys = mock(async (): Promise<number> => 0);
const mockRevokeApiKeysByUser = mock(async (): Promise<number> => 0);

mock.module("@/data/api-keys", () => ({
  authenticateApiKey: mockAuthenticateApiKey,
  disablePluginApiKeys: mockDisablePluginApiKeys,
  listEnabledPluginApiKeyIds: mockListPluginApiKeyIds,
  readApiKeyCreatedBy: (metadata: string | null) => {
    if (!metadata) return null;
    try {
      const parsed = JSON.parse(metadata) as { createdBy?: string };
      return typeof parsed.createdBy === "string" ? parsed.createdBy : null;
    } catch {
      return null;
    }
  },
  resolveCreatorPermissionPoints: mockResolveCreatorPoints,
  resolveOrganizationApiKeyActor: mockResolveOrganizationActor,
  revokeApiKeysByUser: mockRevokeApiKeysByUser,
  revokeLegacyApiKeyById: mock(async () => true),
}));

import {
  API_KEY_DEFAULT_EXPIRATION_DAYS,
  API_KEY_WILDCARD_PERMISSION,
  buildApiKeyServerPlugin,
  keyAllowsPermission,
  listAssignablePermissionPoints,
  resolveApiKeyActor,
  revokeApiKeysForOrganization,
  revokeApiKeysForMemberRemoval,
  revokeApiKeysForUser,
  toApiKeyStatements,
  verifyApiKeyForRequest,
  withTrustedCreatedBy,
} from "./api-key-server-plugin";

/** 插件配置断言面（工厂入参结构，仅在测试内声明） */
interface CapturedConfig {
  configId: string;
  references: string;
  enableMetadata: boolean;
  enableSessionForAPIKeys?: boolean;
  keyExpiration: { minExpiresIn: number; maxExpiresIn: number; defaultExpiresIn: number | null };
  rateLimit: { enabled: boolean; timeWindow: number; maxRequests: number };
  permissions: {
    defaultPermissions: (referenceId: string) => Promise<Record<string, string[]>>;
  };
}

const PLUGIN_KEY = "cp_live_abcdefghijklmnopqrstuvwxyz";

/**
 * 取最近一次工厂入参（断言用；形状由本文件声明的 CapturedConfig 描述）。
 *
 * @returns 双配置数组
 */
function capturedConfigs(): CapturedConfig[] {
  // 形状由被测模块自身构造（buildApiKeyServerPlugin 的字面量），非外部输入
  return captured.at(-1) as CapturedConfig[];
}

/** 组织归属解析成功载荷构造（缩短断言书写） */
function actorOk(userId: string, role: string) {
  return { status: "ok", userId, role };
}

/** 插件 verify 成功载荷构造 */
function verifiedKey(key: Record<string, unknown>) {
  return { valid: true, error: null, key };
}

/** 插件 verify 失败载荷构造 */
function rejectedWith(code: string) {
  return { valid: false, error: { code }, key: null };
}

describe("buildApiKeyServerPlugin（#135/#136 档位 + A-15 权限/限流）", () => {
  beforeEach(() => {
    captured.length = 0;
    mockResolveCreatorPoints.mockReset();
    mockResolveCreatorPoints.mockResolvedValue([]);
    mockResolveOrganizationActor.mockReset();
  });

  it("双配置：用户级 default + 组织级 organization，档位一致（90/365，默认 90 天）", () => {
    buildApiKeyServerPlugin();
    const configs = capturedConfigs();

    expect(configs.map((config) => config.configId)).toEqual(["default", "organization"]);
    expect(configs.map((config) => config.references)).toEqual(["user", "organization"]);
    for (const config of configs) {
      expect(config.keyExpiration.minExpiresIn).toBe(90);
      expect(config.keyExpiration.maxExpiresIn).toBe(365);
      // 插件实现把 defaultExpiresIn 当「秒」用 → 必须按 90 天换算，而不是 90 秒
      expect(config.keyExpiration.defaultExpiresIn).toBe(API_KEY_DEFAULT_EXPIRATION_DAYS * 86_400);
      expect(config.keyExpiration.defaultExpiresIn).toBe(90 * 24 * 60 * 60);
    }
  });

  it("禁止 API Key 冒充浏览器会话（enableSessionForAPIKeys=false）", () => {
    buildApiKeyServerPlugin();
    for (const config of capturedConfigs()) {
      expect(config.enableSessionForAPIKeys).toBe(false);
    }
  });

  it("per-Key 限流参数随配置下发（官方落库并在 verify 内生效，非自研限流器）", () => {
    buildApiKeyServerPlugin();
    for (const config of capturedConfigs()) {
      expect(config.rateLimit).toEqual({ enabled: true, timeWindow: 60_000, maxRequests: 100 });
    }
  });

  it("双配置均启用 metadata 与权限子集钩子（A-14 归属人来源 / A-15 子集来源）", () => {
    buildApiKeyServerPlugin();
    for (const config of capturedConfigs()) {
      expect(config.enableMetadata).toBe(true);
      expect(typeof config.permissions.defaultPermissions).toBe("function");
    }
  });

  it("defaultPermissions（用户配置）写入创建者权限子集", async () => {
    mockResolveCreatorPoints.mockResolvedValue(["users.view", "uploads.access"]);
    buildApiKeyServerPlugin();
    const userConfig = capturedConfigs().find((config) => config.configId === "default")!;

    await expect(userConfig.permissions.defaultPermissions("user-1")).resolves.toEqual({
      cp: ["users.view", "uploads.access"],
    });
    expect(mockResolveCreatorPoints).toHaveBeenCalledWith("user-1", await listAssignablePermissionPoints());
  });

  it("defaultPermissions（组织配置）固定为租户只读，不继承创建者平台权限", async () => {
    buildApiKeyServerPlugin();
    const orgConfig = capturedConfigs().find((config) => config.configId === "organization")!;
    mockResolveCreatorPoints.mockResolvedValue(["api-keys.view"]);
    mockResolveOrganizationActor.mockResolvedValue(actorOk("user-1", "owner"));

    await expect(
      orgConfig.permissions.defaultPermissions("org-9", {
        context: { session: { user: { id: "creator-1" } } },
      }),
    ).resolves.toEqual({ organization: ["read"] });
    await expect(orgConfig.permissions.defaultPermissions("org-9")).resolves.toEqual({
      organization: ["read"],
    });
    expect(mockResolveCreatorPoints).not.toHaveBeenCalled();
    expect(mockResolveOrganizationActor).not.toHaveBeenCalled();
  });
});

describe("withTrustedCreatedBy（官方客户端创建的可信归属）", () => {
  it("保留其它 metadata 字段并覆盖伪造 createdBy", () => {
    expect(withTrustedCreatedBy({ createdBy: "attacker", note: "n" }, "user-1")).toEqual({
      createdBy: "user-1",
      note: "n",
    });
    expect(withTrustedCreatedBy('{"note":"n"}', "user-1")).toEqual({ note: "n", createdBy: "user-1" });
    expect(withTrustedCreatedBy("not-json", "user-1")).toEqual({ createdBy: "user-1" });
    expect(withTrustedCreatedBy(null, "user-1")).toEqual({ createdBy: "user-1" });
  });

  it("原生 create 组织 Key 不再被冻结钩子拦截", async () => {
    const plugin = buildApiKeyServerPlugin() as unknown as {
      hooks: {
        before: Array<{
          matcher: (context: { path?: string }) => boolean;
          handler: (context: Record<string, unknown>) => Promise<unknown>;
        }>;
      };
    };
    const freezeHooks = plugin.hooks.before.filter(
      (item) => item.matcher({ path: "/api-key/create" }) && item.handler.toString().includes("组织 API Key 已暂停"),
    );
    expect(freezeHooks).toHaveLength(0);
  });

  it("原生 create after：回填 createdBy 且不因审计失败阻断", async () => {
    const plugin = buildApiKeyServerPlugin() as unknown as {
      hooks: {
        after: Array<{
          matcher: (context: { path?: string }) => boolean;
          handler: (context: Record<string, unknown>) => Promise<unknown>;
        }>;
      };
    };
    const hook = plugin.hooks.after.find((item) => item.matcher({ path: "/api-key/create" }));
    await expect(
      hook!.handler({
        path: "/api-key/create",
        context: {
          session: { user: { id: "u1" } },
          returned: { id: "k-new" },
        },
        request: new Request("https://app.test/api/auth/api-key/create", { method: "POST" }),
      }),
    ).resolves.toBeUndefined();
    expect(mockSetApiKeyCreatedBy).toHaveBeenCalledWith("k-new", "u1");
  });

  it("原生 update 仅允许改 name：metadata/enabled/expiresIn 被拒", async () => {
    const plugin = buildApiKeyServerPlugin() as unknown as {
      hooks: {
        before: Array<{
          matcher: (context: { path?: string }) => boolean;
          handler: (context: Record<string, unknown>) => Promise<unknown>;
        }>;
      };
    };
    const hook = plugin.hooks.before.find((item) => item.matcher({ path: "/api-key/update" }));
    expect(hook).toBeDefined();
    for (const body of [{ metadata: { createdBy: "x" } }, { enabled: true }, { expiresIn: null }]) {
      await expect(
        hook!.handler({
          path: "/api-key/update",
          body: { keyId: "k1", ...body },
          request: new Request("https://app.test/api/auth/api-key/update", { method: "POST" }),
        }),
      ).rejects.toBeInstanceOf(Error);
    }
  });

  it("原生 delete 后清理同 id legacy 行（防双读复活）", async () => {
    const { revokeLegacyApiKeyById } = (await import("@/data/api-keys")) as unknown as {
      revokeLegacyApiKeyById: ReturnType<typeof mock>;
    };
    const plugin = buildApiKeyServerPlugin() as unknown as {
      hooks: {
        after: Array<{
          matcher: (context: { path?: string }) => boolean;
          handler: (context: Record<string, unknown>) => Promise<unknown>;
        }>;
      };
    };
    const hook = plugin.hooks.after.find((item) => item.matcher({ path: "/api-key/delete" }));
    expect(hook).toBeDefined();
    await hook!.handler({
      path: "/api-key/delete",
      body: { keyId: "k-legacy" },
      context: { session: { user: { id: "u1" } } },
      request: new Request("https://app.test/api/auth/api-key/delete", { method: "POST" }),
    });
    expect(revokeLegacyApiKeyById).toHaveBeenCalledWith("k-legacy");
  });

  it("插件注册 /api-key/create 前置钩子", () => {
    const plugin = buildApiKeyServerPlugin() as unknown as {
      hooks: { before: Array<{ matcher: (context: { path?: string }) => boolean }> };
    };
    expect(plugin.hooks.before.some((hook) => hook.matcher({ path: "/api-key/create" }))).toBe(true);
    expect(plugin.hooks.before.some((hook) => hook.matcher({ path: "/api-key/list" }))).toBe(false);
    const after = (
      plugin as unknown as { hooks: { after: Array<{ matcher: (context: { path?: string }) => boolean }> } }
    ).hooks.after;
    expect(after.some((hook) => hook.matcher({ path: "/api-key/create" }))).toBe(true);
  });
});

describe("keyAllowsPermission / toApiKeyStatements / listAssignablePermissionPoints", () => {
  it("未声明子集（历史 Key / legacy）不得绕过：null/undefined 一律拒绝", () => {
    expect(keyAllowsPermission(null, "users.delete")).toBe(false);
    expect(keyAllowsPermission(undefined, "users.delete")).toBe(false);
    expect(keyAllowsPermission({}, "users.delete")).toBe(false);
  });

  it("声明子集后必须命中；缺失资源或动作一律拒绝", () => {
    const permissions = toApiKeyStatements(["users.view", "api-keys.revoke"]);
    expect(keyAllowsPermission(permissions, "users.view")).toBe(true);
    expect(keyAllowsPermission(permissions, "users.delete")).toBe(false);
    expect(keyAllowsPermission({ other: ["users.view"] }, "users.view")).toBe(false);
  });

  it("通配 * 显式全量放行；仅限同资源（cp）", () => {
    expect(keyAllowsPermission(toApiKeyStatements([API_KEY_WILDCARD_PERMISSION]), "users.delete")).toBe(true);
    expect(keyAllowsPermission({ other: [API_KEY_WILDCARD_PERMISSION] }, "users.delete")).toBe(false);
  });

  it("可发放全集含管理域、可授子集与 uploads.access，且去重", async () => {
    const points = await listAssignablePermissionPoints();
    expect(points).toContain("users.delete");
    expect(points).toContain("dashboard.view");
    expect(points).toContain("uploads.access");
    expect(new Set(points).size).toBe(points.length);
  });
});

describe("verifyApiKeyForRequest（A-14 configId 分派）", () => {
  beforeEach(() => {
    mockVerifyApiKey.mockReset();
    mockGetProfile.mockReset();
    mockAuthenticateApiKey.mockReset();
    mockResolveOrganizationActor.mockReset();

    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({ id: "k1", configId: "default", referenceId: "user-1", permissions: null }),
    );
    mockGetProfile.mockResolvedValue({ id: "user-1", role: "user", banned: false });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockResolveOrganizationActor.mockResolvedValue(actorOk("user-1", "owner"));
  });

  it("空 Key → KEY_NOT_FOUND 且不调用插件端点", async () => {
    const result = await verifyApiKeyForRequest("");
    expect(result).toMatchObject({ ok: false, code: "KEY_NOT_FOUND" });
    expect(mockVerifyApiKey).not.toHaveBeenCalled();
  });

  it("用户 Key 放行并带出实时角色", async () => {
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.principal).toMatchObject({
      keyId: "k1",
      configId: "default",
      kind: "user",
      userId: "user-1",
      role: "user",
      organizationId: null,
      memberRole: null,
      legacy: false,
    });
  });

  it("用户 Key 对应用户被封禁 → 拒绝（OWNER_UNAVAILABLE / 401）", async () => {
    mockGetProfile.mockResolvedValue({ id: "user-1", role: "user", banned: true });
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, status: 401, code: "OWNER_UNAVAILABLE" });
  });

  it("用户 Key 对应用户已注销（profile 缺失）→ 拒绝", async () => {
    mockGetProfile.mockResolvedValue(null);
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, status: 401, code: "OWNER_UNAVAILABLE" });
  });

  it("组织 Key 按 referenceId 解析组织，不再把 orgId 当 userId 查 profile", async () => {
    mockVerifyApiKey.mockResolvedValue(verifiedKey({ id: "k2", configId: "organization", referenceId: "org-9" }));
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(mockResolveOrganizationActor).toHaveBeenCalledWith("org-9", null, ["owner", "admin"]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.principal).toMatchObject({
      kind: "organization",
      configId: "organization",
      organizationId: "org-9",
      memberRole: "owner",
      userId: "user-1",
    });
  });

  it("组织 Key 归属人被禁用 → OWNER_UNAVAILABLE", async () => {
    mockVerifyApiKey.mockResolvedValue(verifiedKey({ id: "k2", configId: "organization", referenceId: "org-9" }));
    mockGetProfile.mockResolvedValue({ id: "user-1", role: "user", banned: true });
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, code: "OWNER_UNAVAILABLE" });
  });

  it("组织 Key 归属人已被移出组织 → 403 ORG_MEMBER_REQUIRED（错误码可区分）", async () => {
    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({
        id: "k2",
        configId: "organization",
        referenceId: "org-9",
        metadata: { createdBy: "user-gone" },
      }),
    );
    mockResolveOrganizationActor.mockResolvedValue({ status: "member-required" });

    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(mockResolveOrganizationActor).toHaveBeenCalledWith("org-9", "user-gone", ["owner", "admin"]);
    expect(result).toMatchObject({ ok: false, status: 403, code: "ORG_MEMBER_REQUIRED" });
  });

  it("metadata 为 JSON 字符串形态时同样解析出 createdBy", async () => {
    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({
        id: "k2",
        configId: "organization",
        referenceId: "org-9",
        metadata: JSON.stringify({ createdBy: "user-7" }),
      }),
    );
    await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(mockResolveOrganizationActor).toHaveBeenCalledWith("org-9", "user-7", ["owner", "admin"]);
  });

  it("metadata 非法形态（数组 / 坏 JSON 字符串）→ 视为无 createdBy", async () => {
    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({ id: "k2", configId: "organization", referenceId: "org-9", metadata: "not-json" }),
    );
    await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(mockResolveOrganizationActor).toHaveBeenCalledWith("org-9", null, ["owner", "admin"]);
  });

  it("组织 Key 的组织已删除 → 401 ORG_NOT_FOUND", async () => {
    mockVerifyApiKey.mockResolvedValue(verifiedKey({ id: "k2", configId: "organization", referenceId: "org-9" }));
    mockResolveOrganizationActor.mockResolvedValue({ status: "org-not-found" });
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, status: 401, code: "ORG_NOT_FOUND" });
  });

  it("插件确定性拒绝逐类映射：过期 / 禁用 / 限流 / 配额，且不回退 legacy", async () => {
    const cases: ReadonlyArray<readonly [string, 401 | 429, string]> = [
      ["KEY_EXPIRED", 401, "KEY_EXPIRED"],
      ["KEY_DISABLED", 401, "KEY_DISABLED"],
      ["RATE_LIMITED", 429, "KEY_RATE_LIMITED"],
      ["USAGE_EXCEEDED", 429, "KEY_RATE_LIMITED"],
    ];
    for (const [pluginCode, status, code] of cases) {
      mockVerifyApiKey.mockResolvedValue(rejectedWith(pluginCode));
      const result = await verifyApiKeyForRequest(PLUGIN_KEY);
      expect(result).toMatchObject({ ok: false, status, code });
      // 确定性拒绝不得回退 legacy（会绕过失效与配额语义）
      expect(mockAuthenticateApiKey).not.toHaveBeenCalled();
    }
  });

  it("权限子集不含要求权限点 → 403 SCOPE_DENIED；含则放行", async () => {
    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({
        id: "k1",
        configId: "default",
        referenceId: "user-1",
        permissions: { cp: ["users.view"] },
      }),
    );
    expect(await verifyApiKeyForRequest(PLUGIN_KEY, "users.delete")).toMatchObject({
      ok: false,
      status: 403,
      code: "SCOPE_DENIED",
    });
    expect((await verifyApiKeyForRequest(PLUGIN_KEY, "users.view")).ok).toBe(true);
  });

  it("插件未命中 → 回退 legacy api_keys 并记日志（A-26 双读窗口）", async () => {
    mockVerifyApiKey.mockResolvedValue(rejectedWith("KEY_NOT_FOUND"));
    mockAuthenticateApiKey.mockResolvedValue({
      id: "legacy-1",
      userId: "user-1",
      prefix: "otb_live_abcd",
    });

    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.principal).toMatchObject({ keyId: "legacy-1", configId: "legacy", legacy: true });
  });

  it("legacy 命中但用户被封禁 → OWNER_UNAVAILABLE（回退通道同样 fail-closed）", async () => {
    mockVerifyApiKey.mockResolvedValue(rejectedWith("INVALID_API_KEY"));
    mockAuthenticateApiKey.mockResolvedValue({
      id: "legacy-1",
      userId: "user-1",
      prefix: "otb_live_abcd",
    });
    mockGetProfile.mockResolvedValue({ id: "user-1", role: "user", banned: true });
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, code: "OWNER_UNAVAILABLE" });
  });

  it("插件 verify 端点抛错 → fail-closed，不得回退 legacy", async () => {
    mockVerifyApiKey.mockRejectedValue(new Error("plugin db down"));
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, status: 401, code: "KEY_NOT_FOUND" });
    expect(mockAuthenticateApiKey).not.toHaveBeenCalled();
  });

  it("legacy 回退查询抛错 → 收敛为 KEY_NOT_FOUND", async () => {
    mockVerifyApiKey.mockResolvedValue(rejectedWith("KEY_NOT_FOUND"));
    mockAuthenticateApiKey.mockRejectedValue(new Error("db down"));
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, status: 401, code: "KEY_NOT_FOUND" });
  });

  it("两通道均未命中 → KEY_NOT_FOUND", async () => {
    mockVerifyApiKey.mockResolvedValue({ valid: false, error: null, key: null });
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, status: 401, code: "KEY_NOT_FOUND" });
  });

  it("插件返回缺 id / referenceId 的行 → KEY_NOT_FOUND（形状异常不放大权限）", async () => {
    mockVerifyApiKey.mockResolvedValue(verifiedKey({ id: null, referenceId: "" }));
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result).toMatchObject({ ok: false, code: "KEY_NOT_FOUND" });
  });

  it("configId 缺省视为 default（官方历史行为：null/undefined 等价默认配置）", async () => {
    mockVerifyApiKey.mockResolvedValue(verifiedKey({ id: "k1", referenceId: "user-1" }));
    const result = await verifyApiKeyForRequest(PLUGIN_KEY);
    expect(result.ok).toBe(true);
    expect(mockResolveOrganizationActor).not.toHaveBeenCalled();
  });
});

describe("resolveApiKeyActor（中间件装配：configId 分派）", () => {
  beforeEach(() => {
    mockVerifyApiKey.mockReset();
    mockGetProfile.mockReset();
    mockAuthenticateApiKey.mockReset();
    mockResolveOrganizationActor.mockReset();

    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({
        id: "k1",
        configId: "default",
        referenceId: "user-1",
        permissions: { cp: ["users.view"] },
      }),
    );
    mockGetProfile.mockResolvedValue({ id: "user-1", role: "user", banned: false });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockResolveOrganizationActor.mockResolvedValue(actorOk("user-1", "owner"));
  });

  it("用户 Key → ownerId=userId，无 organizationId，权限与 configId 原样带出", async () => {
    await expect(resolveApiKeyActor({ key: PLUGIN_KEY })).resolves.toEqual({
      ownerId: "user-1",
      permissions: { cp: ["users.view"] },
      configId: "default",
    });
  });

  it("组织 Key → ownerId=负责人、organizationId=orgId、configId=organization", async () => {
    mockVerifyApiKey.mockResolvedValue(
      verifiedKey({ id: "k2", configId: "organization", referenceId: "org-9", permissions: null }),
    );
    await expect(resolveApiKeyActor({ key: PLUGIN_KEY })).resolves.toEqual({
      ownerId: "user-1",
      organizationId: "org-9",
      permissions: null,
      configId: "organization",
    });
  });

  it("组织 Key 归属人非成员 → null（中间件统一 401）", async () => {
    mockVerifyApiKey.mockResolvedValue(verifiedKey({ id: "k2", configId: "organization", referenceId: "org-9" }));
    mockResolveOrganizationActor.mockResolvedValue({ status: "member-required" });
    await expect(resolveApiKeyActor({ key: PLUGIN_KEY })).resolves.toBeNull();
  });

  it("Key 无效 / 空 Key → null", async () => {
    await expect(resolveApiKeyActor({ key: "" })).resolves.toBeNull();
    mockVerifyApiKey.mockResolvedValue(rejectedWith("KEY_DISABLED"));
    await expect(resolveApiKeyActor({ key: PLUGIN_KEY })).resolves.toBeNull();
  });
});

describe("revokeApiKeysFor* 级联出口（A-48）", () => {
  beforeEach(() => {
    mockUpdateApiKey.mockReset();
    mockUpdateApiKey.mockResolvedValue({ id: "k" });
    mockListPluginApiKeyIds.mockReset();
    mockListPluginApiKeyIds.mockResolvedValue([]);
    mockDisablePluginApiKeys.mockReset();
    mockDisablePluginApiKeys.mockResolvedValue(0);
    mockRevokeApiKeysByUser.mockReset();
    mockRevokeApiKeysByUser.mockResolvedValue(0);
  });

  it("用户级插件 Key 走官方 updateApiKey 逐行禁用，并级联组织 Key + legacy 行", async () => {
    mockListPluginApiKeyIds.mockResolvedValue(["k1", "k2"]);
    mockDisablePluginApiKeys.mockResolvedValue(1);
    mockRevokeApiKeysByUser.mockResolvedValue(2);

    await expect(revokeApiKeysForUser("user-1")).resolves.toBe(5);
    expect(mockListPluginApiKeyIds).toHaveBeenCalledWith("user-1", "default");
    expect(mockUpdateApiKey).toHaveBeenCalledWith({
      body: { keyId: "k1", userId: "user-1", enabled: false },
    });
    expect(mockDisablePluginApiKeys).toHaveBeenCalledWith({
      configId: "organization",
      createdBy: "user-1",
    });
  });

  it("单行官方吊销失败不中断级联（计数只记成功行）", async () => {
    mockListPluginApiKeyIds.mockResolvedValue(["k1", "k2"]);
    mockUpdateApiKey.mockRejectedValueOnce(new Error("boom"));
    mockRevokeApiKeysByUser.mockResolvedValue(1);
    await expect(revokeApiKeysForUser("user-1")).resolves.toBe(2);
  });

  it("组织删除：按 orgId 批量失效组织 Key", async () => {
    mockDisablePluginApiKeys.mockResolvedValue(3);
    await expect(revokeApiKeysForOrganization("org-9")).resolves.toBe(3);
    expect(mockDisablePluginApiKeys).toHaveBeenCalledWith({
      configId: "organization",
      referenceId: "org-9",
    });
  });

  it("成员移除：仅失效该成员签发的组织 Key", async () => {
    mockDisablePluginApiKeys.mockResolvedValue(1);
    await expect(revokeApiKeysForMemberRemoval("org-9", "user-1")).resolves.toBe(1);
    expect(mockDisablePluginApiKeys).toHaveBeenCalledWith({
      configId: "organization",
      referenceId: "org-9",
      createdBy: "user-1",
    });
  });
});
