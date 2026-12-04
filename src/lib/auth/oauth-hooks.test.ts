/**
 * OAuth 判定钩子测试（契约 v2.2.5 C16，I3-09~14）。
 *
 * - buildOAuthProfileCapture：签名载荷（新用户路径）+ attempts 插入（已绑定路径）
 * - oauthUserCreateBefore：验签判定 → 注入/拒绝（302 语义抛错）
 * - oauthSessionCreateBefore：attempts 消费判定 → 写回/拒绝
 * - 路径隔离：非 OAuth（无载荷/无 attempt）→ 放行
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// 密钥类值运行时拼装，规避静态扫描（§原则六）
process.env.BETTER_AUTH_SECRET = ["test-only", "fixture", "secret,", "not", "a", "real", "credential!!"].join(" ");

import { buildOAuthProfileCapture, oauthSessionCreateBefore, oauthUserCreateBefore } from "./oauth-hooks";

// ─── DAL mocks ─────────────────────────────────────
const mockGetProviderDecisionConfig = mock(async () => null);
const mockFindRule = mock(async () => null);
const mockGetRoleByName = mock(async () => null);
const mockFindUserByUniqueField = mock(async () => null);
const mockFindBoundUser = mock(async () => null);
const mockFindBoundAccounts = mock(async () => []);
const mockFindPendingAttempt = mock(async () => null);
const mockConsumeAttempt = mock(async () => true);
const mockInsertAttempt = mock(async () => {});
const mockInsertLoginLog = mock(async () => {});
const mockGetUserById = mock(async () => ({ id: "u1", email: "bound@example.com" }));
const mockUpdateSnapshot = mock(async () => {});

mock.module("@/data/oauth-providers", () => ({
  getProviderDecisionConfig: mockGetProviderDecisionConfig,
}));
mock.module("@/data/oauth-role-rules", () => ({ findRule: mockFindRule }));
mock.module("@/data/roles", () => ({ getRoleByName: mockGetRoleByName }));
mock.module("@/data/users-oauth", () => ({
  findBoundUser: mockFindBoundUser,
  findUserByUniqueField: mockFindUserByUniqueField,
  findBoundAccounts: mockFindBoundAccounts,
  updateOAuthLoginSnapshot: mockUpdateSnapshot,
}));
mock.module("@/data/oauth-login-attempts", () => ({
  findPendingAttempt: mockFindPendingAttempt,
  consumeOAuthLoginAttempt: mockConsumeAttempt,
  insertOAuthLoginAttempt: mockInsertAttempt,
}));
mock.module("@/data/audit-logs", () => ({ insertLoginLog: mockInsertLoginLog }));
mock.module("@/data/users", () => ({ getUserById: mockGetUserById }));

/** 默认通过的 provider 配置 */
function setupAllowProvider(overrides: Record<string, unknown> = {}) {
  mockGetProviderDecisionConfig.mockResolvedValue({
    providerId: "casdoor",
    supportsRoles: true,
    roleClaim: "type",
    defaultLocalRole: null,
    uniqueFields: ["email"],
    duplicatePolicy: "reject",
    ...overrides,
  });
  mockFindRule.mockResolvedValue({ access: "allowed", mappedRole: "normal-user" });
  mockGetRoleByName.mockResolvedValue({
    id: "r1",
    name: "normal-user",
    enabled: true,
    permissions: [],
    isBuiltin: true,
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

beforeEach(() => {
  mockGetProviderDecisionConfig.mockReset();
  mockFindRule.mockReset();
  mockGetRoleByName.mockReset();
  mockFindUserByUniqueField.mockReset();
  mockFindBoundUser.mockReset();
  mockFindBoundAccounts.mockReset();
  mockFindPendingAttempt.mockReset();
  mockConsumeAttempt.mockReset();
  mockInsertAttempt.mockReset();
  mockInsertLoginLog.mockReset();
  mockGetUserById.mockReset();
  mockGetProviderDecisionConfig.mockResolvedValue(null);
  mockFindRule.mockResolvedValue(null);
  mockGetRoleByName.mockResolvedValue(null);
  mockFindUserByUniqueField.mockResolvedValue(null);
  mockFindBoundUser.mockResolvedValue(null);
  mockFindBoundAccounts.mockResolvedValue([]);
  mockFindPendingAttempt.mockResolvedValue(null);
  mockConsumeAttempt.mockResolvedValue(true);
  mockInsertAttempt.mockResolvedValue(undefined);
  mockInsertLoginLog.mockResolvedValue(undefined);
  mockUpdateSnapshot.mockReset();
  mockUpdateSnapshot.mockResolvedValue(undefined);
  mockGetUserById.mockResolvedValue({ id: "u1", email: "bound@example.com" });
});

describe("buildOAuthProfileCapture（I3-09）", () => {
  it("新用户（无绑定）：返回含签名载荷的 profile", async () => {
    mockFindBoundUser.mockResolvedValue(null);
    const capture = buildOAuthProfileCapture("casdoor", "type");
    const out = await capture({ email: "u@example.com", type: "normal-user", id: "sub-1" });
    expect(out.email).toBe("u@example.com");
    expect(typeof out.oauthRoles).toBe("string");
    expect(out.oauthRoles).toContain("v1.");
    // 载荷验签可解析
    const { verifyOAuthRoles } = await import("./oauth-signer");
    const payload = await verifyOAuthRoles(out.oauthRoles as string);
    expect(payload).toEqual({ providerId: "casdoor", roles: ["normal-user"] });
    expect(mockInsertAttempt).not.toHaveBeenCalled();
  });

  it("已绑定用户：插入 attempts 记录（不直写 users）", async () => {
    mockFindBoundUser.mockResolvedValue({ id: "u1", banned: false });
    const capture = buildOAuthProfileCapture("casdoor", "type");
    await capture({ email: "u@example.com", type: "normal-user", id: "sub-1" });
    expect(mockInsertAttempt).toHaveBeenCalledWith({
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user"],
    });
  });

  it("已绑定用户 attempt 落库失败 → 抛错拒绝登录（OCR-H8 fail-closed）", async () => {
    mockFindBoundUser.mockResolvedValue({ id: "u1", banned: false });
    mockInsertAttempt.mockRejectedValue(new Error("db down"));
    const capture = buildOAuthProfileCapture("casdoor", "type");

    await expect(capture({ email: "u@example.com", type: "normal-user", id: "sub-1" })).rejects.toThrow(
      "oauth login attempt persistence failed",
    );
  });

  it("accountId 回退 sub（IdP 仅返回 sub 不返回 id）", async () => {
    mockFindBoundUser.mockResolvedValue({ id: "u1", banned: false });
    const capture = buildOAuthProfileCapture("casdoor", "type");
    await capture({ email: "u@example.com", type: "normal-user", sub: "sub-42" });
    expect(mockInsertAttempt).toHaveBeenCalledWith({
      providerId: "casdoor",
      accountId: "sub-42",
      roles: ["normal-user"],
    });
  });
});

describe("oauthUserCreateBefore（新用户，I3-10/11/14）", () => {
  it("非 OAuth 建号（无载荷）→ 放行", async () => {
    const out = await oauthUserCreateBefore({ email: "a@x.com", name: "A" }, null);
    expect(out).toEqual({ email: "a@x.com", name: "A" });
    expect(mockGetProviderDecisionConfig).not.toHaveBeenCalled();
  });

  it("验签载荷 → 判定通过 → 注入 role/externalRole/externalRoleProvider", async () => {
    setupAllowProvider();
    const { signOAuthRoles } = await import("./oauth-signer");
    const token = await signOAuthRoles("casdoor", ["normal-user"]);
    const out = await oauthUserCreateBefore({ email: "u@example.com", name: "U", oauthRoles: token }, null);
    expect(out.role).toBe("normal-user");
    expect(out.externalRole).toBe("normal-user");
    expect(out.externalRoleProvider).toBe("casdoor");
  });

  it("判定拒绝（无规则）→ 抛模糊 APIError + 审计真实码", async () => {
    mockGetProviderDecisionConfig.mockResolvedValue({
      providerId: "casdoor",
      supportsRoles: true,
      roleClaim: "type",
      defaultLocalRole: null,
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
    });
    mockFindRule.mockResolvedValue(null); // 无规则 → NOT_CONFIGURED
    const { signOAuthRoles } = await import("./oauth-signer");
    const token = await signOAuthRoles("casdoor", ["paid-user"]);
    let thrown: unknown;
    try {
      await oauthUserCreateBefore({ email: "u@example.com", oauthRoles: token }, null);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeDefined();
    expect((thrown as { body?: { code?: string } }).body?.code).toBe("LOGIN_DENIED");
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ result: "error", failReason: expect.stringContaining("OAUTH_ROLE_NOT_CONFIGURED") }),
    );
  });

  it("验签失败（伪造载荷）→ 删除载荷并放行默认角色（不注入）", async () => {
    const out = await oauthUserCreateBefore({ email: "u@example.com", oauthRoles: "v1.fake.sig" }, null);
    expect(out.role).toBeUndefined();
    // input:true 后必须显式删除：否则伪造串会落进 NOT NULL 的 users.oauth_roles
    expect("oauthRoles" in out).toBe(false);
    expect(mockGetProviderDecisionConfig).not.toHaveBeenCalled();
  });
});

describe("oauthSessionCreateBefore（已绑定，I3-12/13/14）", () => {
  it("非 OAuth 会话（无 attempt）→ 放行", async () => {
    mockFindBoundAccounts.mockResolvedValue([{ providerId: "casdoor", accountId: "sub-1", banned: false }]);
    await expect(oauthSessionCreateBefore({ userId: "u1" }, null)).resolves.toBeUndefined();
    expect(mockGetProviderDecisionConfig).not.toHaveBeenCalled();
  });

  it("有 attempt → 判定通过 → 原子消费 + 写回 role/快照", async () => {
    setupAllowProvider();
    mockFindBoundAccounts.mockResolvedValue([{ providerId: "casdoor", accountId: "sub-1", banned: false }]);
    mockFindPendingAttempt.mockResolvedValue({
      id: "a1",
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user"],
    });
    mockConsumeAttempt.mockResolvedValue(true);
    await oauthSessionCreateBefore({ userId: "u1" }, null);
    expect(mockConsumeAttempt).toHaveBeenCalledWith("a1");
    expect(mockUpdateSnapshot).toHaveBeenCalledWith("u1", "normal-user", "normal-user", "casdoor");
  });

  it("判定拒绝（banned）→ 消费 + 审计 + 抛错", async () => {
    mockGetProviderDecisionConfig.mockResolvedValue({
      providerId: "casdoor",
      supportsRoles: true,
      roleClaim: "type",
      defaultLocalRole: null,
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
    });
    mockFindRule.mockResolvedValue({ access: "allowed", mappedRole: "normal-user" });
    mockGetRoleByName.mockResolvedValue({
      id: "r1",
      name: "normal-user",
      enabled: true,
      permissions: [],
      isBuiltin: true,
      description: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockFindBoundAccounts.mockResolvedValue([{ providerId: "casdoor", accountId: "sub-1", banned: true }]);
    mockFindPendingAttempt.mockResolvedValue({
      id: "a1",
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user"],
    });
    await expect(oauthSessionCreateBefore({ userId: "u1" }, null)).rejects.toThrow();
    expect(mockConsumeAttempt).toHaveBeenCalledWith("a1"); // 拒绝也消费
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ failReason: expect.stringContaining("USER_DISABLED") }),
    );
  });

  it("provider 缺失 → fail-closed 拒绝", async () => {
    mockFindBoundAccounts.mockResolvedValue([{ providerId: "ghost", accountId: "s1", banned: false }]);
    mockFindPendingAttempt.mockResolvedValue({ id: "a1", providerId: "ghost", accountId: "s1", roles: ["r1"] });
    await expect(oauthSessionCreateBefore({ userId: "u1" }, null)).rejects.toThrow();
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ failReason: expect.stringContaining("OAUTH_PROVIDER_CONFIG_MISSING") }),
    );
  });
});

describe("回调路径 providerHint（多 IdP 防误消费）", () => {
  it("回调路径 → 仅查询该 provider 的 pending attempt", async () => {
    mockFindBoundAccounts.mockResolvedValue([
      { providerId: "casdoor", accountId: "sub-1", banned: false },
      { providerId: "google", accountId: "g-1", banned: false },
    ]);
    mockFindPendingAttempt.mockResolvedValue(null);

    await oauthSessionCreateBefore({ userId: "u1" }, { path: "/api/auth/callback/casdoor" });

    expect(mockFindPendingAttempt).toHaveBeenCalledTimes(1);
    expect(mockFindPendingAttempt).toHaveBeenCalledWith("casdoor", "sub-1");
  });

  it("非回调路径 → 无 providerHint，遍历全部绑定账号", async () => {
    mockFindBoundAccounts.mockResolvedValue([
      { providerId: "casdoor", accountId: "sub-1", banned: false },
      { providerId: "google", accountId: "g-1", banned: false },
    ]);
    mockFindPendingAttempt.mockResolvedValue(null);

    await oauthSessionCreateBefore({ userId: "u1" }, { path: "/sign-in/email" });

    expect(mockFindPendingAttempt).toHaveBeenCalledTimes(2);
  });
});

describe("A-21 建号开关（OAUTH_ALLOW_ACCOUNT_PROVISIONING=false）", () => {
  it("未绑定新外部账号 → 拒绝建号并审计 OAUTH_PROVISIONING_DISABLED", async () => {
    setupAllowProvider();
    process.env.OAUTH_ALLOW_ACCOUNT_PROVISIONING = "false";
    try {
      const { signOAuthRoles } = await import("./oauth-signer");
      const token = await signOAuthRoles("casdoor", ["paid-user"]);
      await expect(oauthUserCreateBefore({ email: "u@example.com", oauthRoles: token }, null)).rejects.toThrow();
      expect(mockInsertLoginLog).toHaveBeenCalledWith(
        expect.objectContaining({ failReason: expect.stringContaining("OAUTH_PROVISIONING_DISABLED") }),
      );
    } finally {
      delete process.env.OAUTH_ALLOW_ACCOUNT_PROVISIONING;
    }
  });
});

describe("拒绝审计 IP 解析与消费窗口重验（行覆盖收口）", () => {
  it("拒绝审计取 XFF 剥离受信跳后的左值 IP 并携带 UA（新用户路径，A-25 口径）", async () => {
    process.env.TRUSTED_PROXIES = "10.0.0.1/32";
    try {
      const { signOAuthRoles } = await import("./oauth-signer");
      const token = await signOAuthRoles("casdoor", ["paid-user"]);
      const request = new Request("http://localhost/api/auth/callback/casdoor", {
        headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1", "user-agent": "bun-test" },
      });
      await expect(oauthUserCreateBefore({ email: "u@example.com", oauthRoles: token }, { request })).rejects.toThrow();
      expect(mockInsertLoginLog).toHaveBeenCalledWith(
        expect.objectContaining({ ip: "203.0.113.7", userAgent: "bun-test" }),
      );
    } finally {
      delete process.env.TRUSTED_PROXIES;
    }
  });

  it("无 x-forwarded-for 时拒绝审计回退 x-real-ip", async () => {
    const { signOAuthRoles } = await import("./oauth-signer");
    const token = await signOAuthRoles("casdoor", ["paid-user"]);
    const request = new Request("http://localhost/api/auth/callback/casdoor", {
      headers: { "x-real-ip": "198.51.100.9" },
    });
    await expect(oauthUserCreateBefore({ email: "u@example.com", oauthRoles: token }, { request })).rejects.toThrow();
    expect(mockInsertLoginLog).toHaveBeenCalledWith(expect.objectContaining({ ip: "198.51.100.9" }));
  });

  it("判定-消费窗口内用户被禁用 → 拒绝会话创建（consumeAndWriteback 重验）", async () => {
    setupAllowProvider();
    // findPendingAttemptForUser / oauthSessionCreateBefore / consumeAndWriteback 三次查询按序
    mockFindBoundAccounts
      .mockResolvedValueOnce([{ providerId: "casdoor", accountId: "sub-1", banned: false }])
      .mockResolvedValueOnce([{ providerId: "casdoor", accountId: "sub-1", banned: false }])
      .mockResolvedValueOnce([{ providerId: "casdoor", accountId: "sub-1", banned: true }]);
    mockFindPendingAttempt.mockResolvedValue({
      id: "a1",
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user"],
    });
    mockConsumeAttempt.mockResolvedValue(true);
    await expect(oauthSessionCreateBefore({ userId: "u1" }, null)).rejects.toThrow("oauth session denied: user banned");
    expect(mockConsumeAttempt).toHaveBeenCalledWith("a1");
    expect(mockUpdateSnapshot).not.toHaveBeenCalled();
  });

  it("拒绝审计写入失败不阻断拒绝（recordDenied 静默）", async () => {
    mockInsertLoginLog.mockRejectedValueOnce(new Error("audit db down"));
    const { signOAuthRoles } = await import("./oauth-signer");
    const token = await signOAuthRoles("casdoor", ["paid-user"]);
    // 审计失败仍抛模糊拒绝错误
    await expect(oauthUserCreateBefore({ email: "u@example.com", oauthRoles: token }, null)).rejects.toThrow();
  });

  it("拒绝路径 attempt 消费失败不替换原始拒绝错误（内部静默）", async () => {
    setupAllowProvider(); // 角色判定通过 → banned 重判触发 USER_DISABLED
    mockFindBoundAccounts.mockResolvedValue([{ providerId: "casdoor", accountId: "sub-1", banned: true }]);
    mockFindPendingAttempt.mockResolvedValue({
      id: "a1",
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user"],
    });
    mockConsumeAttempt.mockRejectedValueOnce(new Error("consume db down"));
    await expect(oauthSessionCreateBefore({ userId: "u1" }, null)).rejects.toThrow();
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ failReason: expect.stringContaining("USER_DISABLED") }),
    );
  });

  it("findBoundUser 查询失败 → 按未绑定处理继续（.catch 兜底）", async () => {
    mockFindBoundUser.mockRejectedValueOnce(new Error("db down"));
    const capture = buildOAuthProfileCapture("casdoor", "type");
    const out = await capture({ email: "u@example.com", type: "normal-user", id: "sub-1" });
    expect(out.email).toBe("u@example.com");
    expect(mockInsertAttempt).not.toHaveBeenCalled();
  });

  it("签名失败（密钥缺失）→ 返回原 profile（不注入 oauthRoles）", async () => {
    // 清掉运行期缓存的 HMAC 密钥并移除环境变量，令 deriveKey 抛错
    const cacheSlot = (globalThis as { __oauthRolesKey?: unknown }).__oauthRolesKey;
    const prev = process.env.BETTER_AUTH_SECRET;
    delete (globalThis as { __oauthRolesKey?: unknown }).__oauthRolesKey;
    delete process.env.BETTER_AUTH_SECRET;
    try {
      const capture = buildOAuthProfileCapture("casdoor", "type");
      const out = await capture({ email: "u@example.com", type: "normal-user", id: "sub-1" });
      expect(out.email).toBe("u@example.com");
      expect("oauthRoles" in out).toBe(false);
    } finally {
      if (prev !== undefined) process.env.BETTER_AUTH_SECRET = prev;
      if (cacheSlot !== undefined) {
        (globalThis as { __oauthRolesKey?: unknown }).__oauthRolesKey = cacheSlot;
      }
    }
  });

  it("补查用户失败 → 判定仍执行（email 兜底 null，.catch 兜底）", async () => {
    setupAllowProvider();
    mockFindBoundAccounts.mockResolvedValue([{ providerId: "casdoor", accountId: "sub-1", banned: false }]);
    mockFindPendingAttempt.mockResolvedValue({
      id: "a1",
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user"],
    });
    mockGetUserById.mockRejectedValueOnce(new Error("db down"));
    await oauthSessionCreateBefore({ userId: "u1" }, null);
    expect(mockUpdateSnapshot).toHaveBeenCalledWith("u1", "normal-user", "normal-user", "casdoor");
  });
});
