/**
 * oRPC 中间件链测试（src/server/middlewares/index.ts，契约 §8）
 *
 * authMiddleware 三分支：
 * - 会话 Cookie 通道：session.user 存在 → user + authType=session；banned → 401
 * - Bearer API Key 通道：合法 Key → user + authType=api-key；无效 Key → 401
 * - 未认证 → user=null + authType=none（不抛错）
 *
 * requireAuthMiddleware：未认证 → 401；已认证但用户不存在 → 401；正常放行
 * requirePermission：未认证 → 401；权限不足 → 403；通过 → 放行
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));
import { ORPCError } from "@orpc/server";

import { describe, it, expect, mock, beforeEach } from "bun:test";

const TEST_FIXTURE_1 = ["legacy"].join("");
const TEST_FIXTURE_2 = ["default"].join("");
const TEST_FIXTURE_3 = ["organization"].join("");

mock.module("server-only", () => ({}));

// ─── 依赖 mock ──────────────────────────────────────

const mockGetSession = mock(async () => ({ user: null }));
// W7：authenticateSession 以 returnHeaders:true 调用 getSession（取回刷新的会话
// cookie）——适配层保持「mockGetSession 收到完整 input、返回 payload」的既有
// 测试契约；mockRefreshHeaders 供 cookie 转发断言注入
const mockRefreshHeaders = mock((): Headers => new Headers());
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async (input: { returnHeaders?: boolean }) => {
        const payload = await mockGetSession(input);
        return input.returnHeaders ? { headers: mockRefreshHeaders(), response: payload } : payload;
      },
      // 通道 B（#135/#136）：插件 Key 验证（verifyPluginApiKey 经 auth.api 调用）
      verifyApiKey: mockVerifyApiKey,
    },
  },
}));

const mockVerifyApiKey = mock(async () => ({
  valid: false,
  error: { code: "KEY_NOT_FOUND" },
  key: null,
}));

const mockAuthenticateApiKey = mock(async () => null);
mock.module("@/data/api-keys", () => ({
  authenticateApiKey: mockAuthenticateApiKey,
}));

const mockGetProfile = mock(async () => null);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
}));

// #75 写路径实时会话兜底：getOpenAPIMeta 控制写/读语义；hasLiveSession 可控
const mockLiveMeta = mock((): { method?: string; path?: string } | undefined => undefined);
const mockTwoFactorRequired = mock(async () => false);
const mockUserTwoFactorEnabled = mock(async () => false);
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: mockTwoFactorRequired,
  isUserTwoFactorEnabled: mockUserTwoFactorEnabled,
  isTwoFactorEnrollmentAllowedPath: (path: string) => path === "/profile" || path.startsWith("/profile/"),
}));
mock.module("@orpc/openapi", () => ({
  getOpenAPIMeta: (...args: unknown[]) => mockLiveMeta(...(args as [unknown])),
}));
const mockHasLiveSession = mock(async () => true);
mock.module("@/lib/auth/live-session", () => ({
  hasLiveSession: (...args: unknown[]) => mockHasLiveSession(...(args as [Headers])),
}));

const {
  authMiddleware,
  optionalAuthMiddleware,
  requireAuthMiddleware,
  requirePermission,
  requireOrganizationKey,
  requireSessionAuth,
  checkSensitiveRateLimit,
} = await import("./index");

// ─── 测试数据 ───────────────────────────────────────

const sessionUser = {
  id: "u1",
  email: "a@example.com",
  name: "Alice",
  role: "user",
};

const sessionContext = {
  headers: new Headers(),
  user: null,
  authType: "none",
  requestId: "req-1",
  ip: "127.0.0.1",
} as const;

/** 执行中间件并捕获输出 context */
async function runMiddleware(
  middleware: unknown,
  baseContext: typeof sessionContext = sessionContext,
  procedure?: unknown,
  path?: readonly string[],
  input?: unknown,
) {
  const mw = middleware as (options: {
    context: unknown;
    next: (opts?: { context?: unknown; output?: unknown }) => unknown;
    procedure?: unknown;
    path?: readonly string[];
  }) => unknown;
  let passedContext: unknown = null;
  let passedOutput: unknown = null;
  let nextCalled = false;
  const result = await mw(
    {
      context: { ...baseContext },
      procedure,
      path,
      input,
      next: (opts) => {
        nextCalled = true;
        passedContext = opts?.context ?? undefined;
        passedOutput = opts?.output ?? undefined;
        return { context: passedContext, output: passedOutput };
      },
    },
    input,
  );
  return { result, passedContext, passedOutput, nextCalled };
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockLiveMeta.mockReset();
  mockTwoFactorRequired.mockReset();
  mockTwoFactorRequired.mockResolvedValue(false);
  mockUserTwoFactorEnabled.mockReset();
  mockUserTwoFactorEnabled.mockResolvedValue(false);
  mockLiveMeta.mockImplementation((): { method?: string } | undefined => undefined);
  mockHasLiveSession.mockReset();
  mockHasLiveSession.mockImplementation(async () => true);
  mockAuthenticateApiKey.mockReset();
  mockGetProfile.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockAuthenticateApiKey.mockResolvedValue(null);
  mockGetProfile.mockResolvedValue(null);
});

describe("authMiddleware（双通道认证）", () => {
  it("会话通道：session.user 存在 → 注入 user 与 authType=session", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser });
    const { passedContext, nextCalled } = await runMiddleware(authMiddleware);
    expect(nextCalled).toBe(true);
    expect(passedContext).toEqual({
      user: { id: "u1", email: "a@example.com", name: "Alice", role: "user" },
      authType: "session",
    });
  });

  it("会话通道：banned 用户 → 401 UNAUTHORIZED（契约 ★P1-7）", async () => {
    mockGetSession.mockResolvedValue({ user: { ...sessionUser, banned: true } });
    await expect(runMiddleware(authMiddleware)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("API Key 通道：Bearer 合法 Key → 注入 user 与 authType=api-key", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue({ userId: "u2" });
    mockGetProfile.mockResolvedValue({
      id: "u2",
      email: "key@example.com",
      name: "KeyBot",
      role: "user",
    });
    const { passedContext, nextCalled } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      headers: new Headers({ authorization: "Bearer otb_live_secret" }),
    });
    expect(nextCalled).toBe(true);
    expect(passedContext).toMatchObject({
      user: { id: "u2", email: "key@example.com", name: "KeyBot", role: "user" },
      authType: "api-key",
      apiKeyConfigId: TEST_FIXTURE_1,
      keyPermissions: null,
    });
  });

  it("API Key 通道：用户不存在（已注销）→ 401 账号不可用（P0-2 修复）", async () => {
    mockAuthenticateApiKey.mockResolvedValue({ userId: "u3" });
    mockGetProfile.mockResolvedValue(null);
    await expect(
      runMiddleware(authMiddleware, {
        ...sessionContext,
        headers: new Headers({ authorization: "Bearer otb_live_secret" }),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("API Key 通道：banned 用户 → 401 账号不可用（P0-2 修复）", async () => {
    mockAuthenticateApiKey.mockResolvedValue({ userId: "u3" });
    mockGetProfile.mockResolvedValue({ id: "u3", email: null, name: "X", role: "user", banned: true });
    await expect(
      runMiddleware(authMiddleware, {
        ...sessionContext,
        headers: new Headers({ authorization: "Bearer otb_live_secret" }),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("API Key 通道：Key 无效 → 401 UNAUTHORIZED", async () => {
    mockAuthenticateApiKey.mockResolvedValue(null);
    await expect(
      runMiddleware(authMiddleware, {
        ...sessionContext,
        headers: new Headers({ authorization: "Bearer bad-key" }),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("未认证：无会话无 Bearer → user=null + authType=none（不抛错）", async () => {
    const { passedContext, nextCalled } = await runMiddleware(authMiddleware);
    expect(nextCalled).toBe(true);
    expect(passedContext).toEqual({ user: null, authType: "none" });
  });

  it("会话解析抛错（auth 基础设施故障）→ 降级为未认证，不把公开端点打成 500", async () => {
    mockGetSession.mockRejectedValue(new Error("db down"));
    const { passedContext, nextCalled } = await runMiddleware(authMiddleware);
    expect(nextCalled).toBe(true);
    expect(passedContext).toEqual({ user: null, authType: "none" });
  });

  it("非 Bearer Authorization 头不触发 API Key 通道", async () => {
    const { passedContext } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      // 假凭证字面量（"user:pass" base64），负向测试用例非真实密钥
      headers: new Headers({ authorization: "Basic dXNlcjpwYXNz" }), // nosemgrep
    });
    expect(passedContext).toEqual({ user: null, authType: "none" });
  });
});

describe("requireAuthMiddleware（认证守卫）", () => {
  it("未认证（user=null）→ 401", async () => {
    const mw = requireAuthMiddleware as unknown as (options: { context: unknown; next: () => unknown }) => unknown;
    await expect(mw({ context: sessionContext, next: () => ({}) })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("已认证但用户不存在 → 401 账号不可用", async () => {
    mockGetProfile.mockResolvedValue(null);
    const mw = requireAuthMiddleware as unknown as (options: { context: unknown; next: () => unknown }) => unknown;
    await expect(
      mw({
        context: { ...sessionContext, user: { id: "gone", email: null, name: "", role: "user" } },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("已认证且用户存在 → 放行", async () => {
    mockGetProfile.mockResolvedValue({ id: "u1" });
    const mw = requireAuthMiddleware as unknown as (options: { context: unknown; next: () => unknown }) => unknown;
    const result = await mw({
      context: { ...sessionContext, user: { id: "u1", email: null, name: "", role: "user" } },
      next: () => ({ ok: "passed" }),
    });
    expect(result).toEqual({ ok: "passed" });
  });
});

describe("requirePermission（权限守卫工厂）", () => {
  it("请求已中止 → TIMEOUT", async () => {
    const mw = requirePermission("users.view") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(
      mw({
        context: { ...sessionContext, signal: AbortSignal.abort() },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("未声明权限点 → INTERNAL_ERROR", async () => {
    const mw = requirePermission() as unknown as (options: {
      context: unknown;
      procedure?: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(mw({ context: sessionContext, procedure: {}, next: () => ({}) })).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
    });
  });

  it("登录级权限点 → 放行", async () => {
    const mw = requirePermission("authenticated") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    const result = await mw({
      context: {
        ...sessionContext,
        user: { id: "u1", email: null, name: "", role: "normal-user" },
      },
      next: () => ({ ok: "authenticated" }),
    });
    expect(result).toEqual({ ok: "authenticated" });
  });

  it("未认证 → 401", async () => {
    const mw = requirePermission("users.view") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(mw({ context: sessionContext, next: () => ({}) })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("权限不足（user 请求 Admin 专属点）→ 403 FORBIDDEN", async () => {
    // 真实 hasPermission：user 角色无 users.delete 权限
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "normal-user",
      banned: false,
    });
    const mw = requirePermission("users.delete") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(
      mw({
        context: {
          ...sessionContext,
          user: { id: "u1", email: null, name: "", role: "normal-user" },
        },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("API Key 子集未覆盖所需权限 → 403（即使创建者角色有权限）", async () => {
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "admin",
      banned: false,
    });
    const mw = requirePermission("users.delete") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(
      mw({
        context: {
          ...sessionContext,
          user: { id: "u1", email: null, name: "", role: "admin" },
          authType: "api-key",
          keyPermissions: { cp: ["api-keys.view"] },
        },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("API Key 子集覆盖所需权限 → 放行", async () => {
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "admin",
      banned: false,
    });
    mockHasPermission.mockResolvedValueOnce(true);
    const mw = requirePermission("api-keys.view") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(
      mw({
        context: {
          ...sessionContext,
          user: { id: "u1", email: null, name: "", role: "admin" },
          authType: "api-key",
          keyPermissions: { cp: ["api-keys.view"] },
        },
        next: () => ({}),
      }),
    ).resolves.toBeDefined();
  });

  it("有权限（user 请求 dashboard.view）→ 放行", async () => {
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "normal-user",
      banned: false,
    });
    // OCR-M1：hasPermission mock——normal-user 对 dashboard.view 有权限
    mockHasPermission.mockResolvedValueOnce(true);
    const mw = requirePermission("dashboard.view") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    const result = await mw({
      context: { ...sessionContext, user: { id: "u1", email: null, name: "", role: "user" } },
      next: () => ({ ok: "passed" }),
    });
    expect(result).toEqual({ ok: "passed" });
  });

  it("user 请求管理域只读点（users.view）→ 403 FORBIDDEN（S1 收紧）", async () => {
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "normal-user",
      banned: false,
    });
    const mw = requirePermission("users.view") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(
      mw({
        context: { ...sessionContext, user: { id: "u1", email: null, name: "", role: "user" } },
        next: () => ({ ok: "passed" }),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("admin 请求 Admin 专属权限点 → 放行", async () => {
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "admin",
      banned: false,
    });
    const mw = requirePermission("users.delete") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    const result = await mw({
      context: { ...sessionContext, user: { id: "u1", email: null, name: "", role: "admin" } },
      next: () => ({ ok: "passed" }),
    });
    expect(result).toEqual({ ok: "passed" });
  });

  it("已禁用用户（profile.banned）→ 401（R2-F2：DB 实时校验）", async () => {
    mockGetProfile.mockResolvedValue({
      id: "u1",
      email: null,
      name: "",
      role: "user",
      banned: true,
    });
    const mw = requirePermission("users.view") as unknown as (options: {
      context: unknown;
      next: () => unknown;
    }) => unknown;
    await expect(
      mw({
        context: { ...sessionContext, user: { id: "u1", email: null, name: "", role: "user" } },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("checkSensitiveRateLimit（敏感凭证操作专用限流）", () => {
  it("同一 IP 10s 窗口内第 4 次调用 → 抛 429 RATE_LIMITED（对齐 change-password 3/10s 口径）", () => {
    // 专用限流器为模块级状态：同一 IP 连续调用消耗窗口配额
    const ip = "198.51.100.9";
    expect(() => checkSensitiveRateLimit(ip)).not.toThrow();
    expect(() => checkSensitiveRateLimit(ip)).not.toThrow();
    expect(() => checkSensitiveRateLimit(ip)).not.toThrow();
    expect(() => checkSensitiveRateLimit(ip)).toThrow("请求过于频繁");
  });

  it("未传 IP → 按 unknown 键独立计数并放行", () => {
    expect(() => checkSensitiveRateLimit(undefined)).not.toThrow();
  });

  it("桶数超过 10_000 时仍拒绝超额请求并清理空桶（内存防膨胀维护分支）", () => {
    // 播种 10001 个独立 IP 桶，越过 buckets.size > 10_000 清理阈值
    const seedIp = "198.51.100.250";
    for (let i = 0; i < 10_001; i++) {
      checkSensitiveRateLimit(`pressure-${i}`);
    }
    // 同一 IP 连打 3 次填满窗口后，第 4 次进入超限分支触发清理并拒绝
    checkSensitiveRateLimit(seedIp);
    checkSensitiveRateLimit(seedIp);
    checkSensitiveRateLimit(seedIp);
    expect(() => checkSensitiveRateLimit(seedIp)).toThrow("请求过于频繁");
  });
});

// ─── #90 配套：写操作审计中间件 ─────────────────────

const mockRecordAuditEvent = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: (...args: unknown[]) => mockRecordAuditEvent(...(args as [unknown])),
  AUDIT_SOURCE: {
    AUTH_HOOK: "auth-hook",
    PLUGIN_HOOK: "plugin-hook",
    ORPC: "orpc",
    LEGACY: "legacy",
  },
}));

const { auditWriteMiddleware } = await import("./index");

describe("auditWriteMiddleware（写操作审计）", () => {
  beforeEach(() => {
    mockRecordAuditEvent.mockClear();
  });

  it("camelCase 动作归一：users.batchDelete → user.delete / resource=user", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["users", "batchDelete"],
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "user.delete", resource: "user" }),
    );
  });

  it("POST 成功 → 记录 `resource.action` 审计（含用户/角色/requestId/来源）", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["apiKeys"],
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
    const payload = mockRecordAuditEvent.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      action: "apikey.create",
      resource: "apikey",
      status: "success",
      source: "orpc",
      userId: "u1",
      userName: "Alice",
      actorRole: "admin",
      requestId: "req-1",
    });
  });

  it("#126：input 携带 title 时 summary 附加业务语义（PATCH body.title 同样提取）", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["content", "announcements", "admin", "create"],
      { title: "中秋活动公告", contentType: "alert" },
    );
    const payload = mockRecordAuditEvent.mock.calls[0]?.[0] as { summary: string };
    expect(payload.summary).toContain("中秋活动公告");

    mockRecordAuditEvent.mockClear();
    mockLiveMeta.mockImplementation(() => ({ method: "PATCH" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["content", "banners", "admin", "update"],
      { id: "b1", body: { title: "春季 Banner" } },
    );
    const patchPayload = mockRecordAuditEvent.mock.calls[0]?.[0] as { summary: string };
    expect(patchPayload.summary).toContain("春季 Banner");
  });

  it("#126：无 title/name 的 input → summary 保持 method+path，不注水", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["users"],
      { someField: 1 },
    );
    const payload = mockRecordAuditEvent.mock.calls[0]?.[0] as { summary: string };
    expect(payload.summary).toBe("oRPC POST /users");
  });

  it("审计写入失败不阻断业务（失败静默）", async () => {
    mockRecordAuditEvent.mockRejectedValueOnce(new Error("audit down"));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    const { nextCalled } = await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["users"],
      { name: "x" },
    );
    expect(nextCalled).toBe(true);
  });

  it("GET 读操作 → 不写审计", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "GET" }));
    await runMiddleware(auditWriteMiddleware, sessionContext, { $orpc: {} }, ["api-keys"]);
    expect(mockRecordAuditEvent).not.toHaveBeenCalled();
  });

  it("业务失败（next 抛错）→ 写 status=error + errorCode 后原样重抛（不吞错）", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "DELETE" }));
    const mw = auditWriteMiddleware as (options: {
      context: unknown;
      next: () => Promise<never>;
      procedure?: unknown;
      path?: readonly string[];
    }) => Promise<unknown>;
    await expect(
      mw({
        context: { ...sessionContext },
        procedure: { $orpc: {} },
        path: ["users"],
        next: () => Promise.reject(new ORPCError("FORBIDDEN", { message: "forbidden" })),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "user.delete",
        resource: "user",
        status: "error",
        errorCode: "FORBIDDEN",
        requestId: "req-1",
      }),
    );
  });

  it("未知异常（无 code）→ error 行不写 errorCode，仍重抛原异常", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    const mw = auditWriteMiddleware as (options: {
      context: unknown;
      next: () => Promise<never>;
      procedure?: unknown;
      path?: readonly string[];
    }) => Promise<unknown>;
    await expect(
      mw({
        context: { ...sessionContext },
        procedure: { $orpc: {} },
        path: ["users"],
        next: () => Promise.reject(new Error("db down")),
      }),
    ).rejects.toThrow("db down");
    const payload = mockRecordAuditEvent.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.status).toBe("error");
    expect(payload.errorCode).toBeUndefined();
  });

  it("资源段本身为 email 时按 HTTP 方法派生 create/delete（不误判 update）", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["email", "providers"],
      {},
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "email.create" }));

    mockRecordAuditEvent.mockClear();
    mockLiveMeta.mockImplementation(() => ({ method: "DELETE" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["email", "providers", "delete"],
      {},
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "email.delete" }));
  });

  it("PUT 写操作 → 按 update 语义审计（oauth upsert 缺口）", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "PUT" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["oauth", "roles", "upsert"],
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "oauth.update", status: "success" }),
    );
  });

  it("专用审计路径（profile 更新/改密、organizations 子树）→ 不写通用行（防双写）", async () => {
    mockLiveMeta.mockImplementation(() => ({ method: "PATCH" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "user" }, authType: "session" },
      { $orpc: {} },
      ["profile", "update"],
      { name: "Alice" },
    );
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "user" }, authType: "session" },
      { $orpc: {} },
      ["profile", "changePassword"],
      { oldPassword: "a", newPassword: "b" },
    );
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    await runMiddleware(
      auditWriteMiddleware,
      { ...sessionContext, user: { id: "u1", email: null, name: "Alice", role: "admin" }, authType: "session" },
      { $orpc: {} },
      ["organizations", "members", "create"],
      { email: "x@y.z" },
    );
    expect(mockRecordAuditEvent).not.toHaveBeenCalled();
  });
});

describe("requireSessionAuth（交互会话守卫）", () => {
  it("API Key 通道 → 403，不继续", async () => {
    await expect(
      runMiddleware(requireSessionAuth, {
        ...sessionContext,
        authType: "api-key",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("会话通道 → 放行", async () => {
    const { nextCalled } = await runMiddleware(requireSessionAuth, {
      ...sessionContext,
      authType: "session",
      user: { id: "u1", email: null, name: "Alice", role: "user" },
    });
    expect(nextCalled).toBe(true);
  });
});

describe("authMiddleware 写路径禁用 cookieCache（#75）", () => {
  const procedureStub = { $orpc: {} };

  it("会话通道 + POST → getSession 携带 disableCookieCache:true（DB 实时校验）", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    const { nextCalled, passedContext } = await runMiddleware(authMiddleware, sessionContext, procedureStub);
    expect(nextCalled).toBe(true);
    expect((passedContext as { authType?: string }).authType).toBe("session");
    const call = mockGetSession.mock.calls[0]?.[0] as { query?: { disableCookieCache?: boolean } };
    expect(call?.query?.disableCookieCache).toBe(true);
  });

  it("W7：getSession 刷新的会话 cookie 经 resHeaders 回写客户端（cookieCache 重建场景）", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    const refreshed = new Headers();
    refreshed.append("set-cookie", "better-auth.session_token.refreshed.1");
    refreshed.append("set-cookie", "better-auth.session_token.refreshed.2");
    mockRefreshHeaders.mockImplementation(() => refreshed);

    // resHeaders 由 ResponseHeadersHandlerPlugin 注入；测试以显式 Headers 模拟
    const resHeaders = new Headers();
    const contextWithRes = { ...sessionContext, resHeaders };
    const { nextCalled } = await runMiddleware(authMiddleware, contextWithRes, procedureStub);

    expect(nextCalled).toBe(true);
    const forwarded = resHeaders.getSetCookie();
    expect(forwarded).toContain("better-auth.session_token.refreshed.1");
    expect(forwarded).toContain("better-auth.session_token.refreshed.2");
  });

  it("W7：无 resHeaders（直调场景）时跳过 cookie 转发且不报错", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    mockLiveMeta.mockImplementation(() => ({ method: "GET" }));
    mockRefreshHeaders.mockImplementation(() => {
      throw new Error("无 resHeaders 时不应读取刷新头");
    });

    const { nextCalled } = await runMiddleware(authMiddleware, sessionContext, procedureStub);
    expect(nextCalled).toBe(true);
  });

  it("会话通道 + POST + DB 无会话行（登出后重放）→ 判定为未认证（下游 requireAuth 401）", async () => {
    mockGetSession.mockImplementation(async () => null);
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    const { nextCalled, passedContext } = await runMiddleware(authMiddleware, sessionContext, procedureStub);
    expect(nextCalled).toBe(true);
    expect((passedContext as { authType?: string }).authType).toBe("none");
  });

  it("读路径（GET）→ 不携带 disableCookieCache（缓存语义不变）", async () => {
    mockGetSession.mockImplementation(async () => ({ user: sessionUser }));
    await runMiddleware(authMiddleware, sessionContext, procedureStub);
    const call = mockGetSession.mock.calls[0]?.[0] as { disableCookieCache?: boolean };
    expect(call?.disableCookieCache).toBeFalsy();
  });

  it("API Key 通道写操作不触发会话解析（该通道本就实时查库）", async () => {
    mockAuthenticateApiKey.mockImplementation(async () => ({ userId: "u1", keyId: "k1" }));
    mockGetProfile.mockImplementation(async () => ({
      id: "u1",
      email: "a@example.com",
      name: "A",
      role: "user",
      banned: false,
    }));
    mockLiveMeta.mockImplementation(() => ({ method: "POST" }));
    const keyContext = {
      headers: new Headers({ authorization: "Bearer key-1" }),
      user: null,
      authType: "none",
      requestId: "req-2",
      ip: "127.0.0.1",
    };
    const { nextCalled, passedContext } = await runMiddleware(authMiddleware, keyContext, procedureStub);
    expect(nextCalled).toBe(true);
    expect((passedContext as { authType?: string }).authType).toBe("api-key");
  });
});

describe("通道 B：better-auth 插件 Key（#135/#136 双通道）", () => {
  it("通道 A 未命中 + verifyApiKey 命中（userId）→ 注入 user 与 authType=api-key", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue({
      valid: true,
      key: { id: "k9", referenceId: "u9", configId: "default", userId: "u9" },
    });
    mockGetProfile.mockResolvedValue({
      id: "u9",
      email: "plugin@example.com",
      name: "Plugin",
      role: "user",
    });

    const { passedContext, nextCalled } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      headers: new Headers({ authorization: "Bearer fixture-plugin-key" }),
    });

    expect(nextCalled).toBe(true);
    expect(mockVerifyApiKey).toHaveBeenCalledWith({ body: { key: "fixture-plugin-key" } });
    expect(passedContext).toEqual({
      user: { id: "u9", email: "plugin@example.com", name: "Plugin", role: "user" },
      authType: "api-key",
      keyPermissions: null,
      apiKeyConfigId: TEST_FIXTURE_2,
    });
  });

  it("通道 B：verifyApiKey 返回 permissions → 注入 keyPermissions（A-15 二次收敛）", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue({
      valid: true,
      key: { id: "k9", referenceId: "u9", configId: "default", permissions: { cp: ["api-keys.view"] } },
    });
    mockGetProfile.mockResolvedValue({
      id: "u9",
      email: "plugin@example.com",
      name: "Plugin",
      role: "user",
    });

    const { passedContext } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      headers: new Headers({ authorization: "Bearer fixture-plugin-key" }),
    });

    expect(passedContext.keyPermissions).toEqual({ cp: ["api-keys.view"] });
  });

  it("通道 B：permissions 非字符串数组（异常形状）→ 视为未声明（字段省略）", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue({
      valid: true,
      key: { id: "k9", referenceId: "u9", configId: "default", permissions: { cp: "api-keys.view" } },
    });
    mockGetProfile.mockResolvedValue({ id: "u9", email: null, name: "P", role: "user" });

    const { passedContext } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      headers: new Headers({ authorization: "Bearer fixture-plugin-key" }),
    });

    expect(passedContext).toHaveProperty("keyPermissions", null);
  });

  it("通道 A（历史 Key）无权限子集 → 不注入 keyPermissions", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue({ userId: "u2" });
    mockGetProfile.mockResolvedValue({ id: "u2", email: null, name: "Legacy", role: "user" });

    const { passedContext } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      headers: new Headers({ authorization: "Bearer otb_live_secret" }),
    });

    expect(passedContext).toHaveProperty("keyPermissions", null);
  });

  it("通道 B：key 仅含 referenceId → 回退归属（ownerId）", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue({
      valid: true,
      key: { id: "k10", referenceId: "org-member-1", configId: "default" },
    });
    mockGetProfile.mockResolvedValue({
      id: "org-member-1",
      email: "m@example.com",
      name: "M",
      role: "user",
    });

    const { passedContext } = await runMiddleware(authMiddleware, {
      ...sessionContext,
      headers: new Headers({ authorization: "Bearer fixture-org-key" }),
    });

    expect((passedContext as { user: { id: string } }).user.id).toBe("org-member-1");
  });

  it("通道 B：verifyApiKey 基础设施异常 → 降级未认证 401", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockVerifyApiKey.mockRejectedValue(new Error("verify infra down"));

    await expect(
      runMiddleware(authMiddleware, {
        ...sessionContext,
        headers: new Headers({ authorization: "Bearer fixture-plugin-key" }),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("认证后限流：超出窗口 → 429 RATE_LIMITED（IP 兜底分支）", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue(null);
    // 独立 IP：不影响其他用例的限流窗口（真实 MemoryRateLimiter，无时钟推进）
    const ctx = {
      ...sessionContext,
      headers: new Headers(),
      ip: "rate-limit-exhaust-ip",
    };
    let last: unknown;
    for (let i = 0; i < 101; i += 1) {
      last = await runMiddleware(authMiddleware, ctx).then(
        () => null,
        (e: unknown) => e,
      );
      if (last) break;
    }
    expect((last as { code?: string }).code).toBe("RATE_LIMITED");
  });
});

describe("requireOrganizationKey（组织 API Key 守卫）", () => {
  const run = requireOrganizationKey as unknown as (options: { context: unknown; next: () => unknown }) => unknown;

  it("非组织 API Key → 401", async () => {
    await expect(
      run({
        context: { ...sessionContext, user: null, authType: "api-key", apiKeyConfigId: TEST_FIXTURE_2 },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("组织 Key 未声明 read → 403", async () => {
    await expect(
      run({
        context: {
          ...sessionContext,
          user: null,
          authType: "api-key",
          apiKeyConfigId: TEST_FIXTURE_3,
          apiKeyOrganizationId: "org-1",
          keyPermissions: { organization: [] },
        },
        next: () => ({}),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("组织 Key 拥有 read → 放行", async () => {
    const result = await run({
      context: {
        ...sessionContext,
        user: null,
        authType: "api-key",
        apiKeyConfigId: TEST_FIXTURE_3,
        apiKeyOrganizationId: "org-1",
        keyPermissions: { organization: ["read"] },
      },
      next: () => ({ ok: "passed" }),
    });
    expect(result).toEqual({ ok: "passed" });
  });
});

describe("requirePermission 强制 2FA", () => {
  const run = requirePermission("users.view") as unknown as (options: {
    context: unknown;
    procedure?: unknown;
    next: (opts?: { context?: unknown }) => unknown;
  }) => unknown;

  beforeEach(() => {
    mockGetProfile.mockReset();
    mockGetProfile.mockResolvedValue({ id: "u1", email: null, name: "Alice", role: "admin", banned: false });
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({ user: sessionUser });
    mockRefreshHeaders.mockReset();
    mockRefreshHeaders.mockReturnValue(new Headers());
    mockTwoFactorRequired.mockReset();
    mockTwoFactorRequired.mockResolvedValue(false);
    mockUserTwoFactorEnabled.mockReset();
    mockUserTwoFactorEnabled.mockResolvedValue(false);
    mockLiveMeta.mockReset();
  });

  function sessionContextWithUser() {
    return { ...sessionContext, user: sessionUser, authType: "session" as const };
  }

  it("策略开启 + 未绑定 + 非豁免路径 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser });
    mockLiveMeta.mockReturnValue({ method: "GET", path: "/notifications" });
    mockTwoFactorRequired.mockResolvedValue(true);
    await expect(run({ context: sessionContextWithUser(), procedure: {}, next: () => ({}) })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("策略开启 + 未绑定 + /profile → 放行", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser });
    mockLiveMeta.mockReturnValue({ method: "GET", path: "/profile" });
    mockTwoFactorRequired.mockResolvedValue(true);
    const result = await run({
      context: sessionContextWithUser(),
      procedure: {},
      next: () => ({ ok: "passed" }),
    });
    expect(result).toEqual({ ok: "passed" });
  });

  it("策略开启 + 已绑定 → 放行", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser });
    mockLiveMeta.mockReturnValue({ method: "GET", path: "/notifications" });
    mockTwoFactorRequired.mockResolvedValue(true);
    mockUserTwoFactorEnabled.mockResolvedValue(true);
    const result = await run({
      context: sessionContextWithUser(),
      procedure: {},
      next: () => ({ ok: "passed" }),
    });
    expect(result).toEqual({ ok: "passed" });
  });
});

describe("optionalAuthMiddleware（公开端点）", () => {
  it("无会话且无 Bearer → 安静降级为游客，不抛 401", async () => {
    const { passedContext, nextCalled } = await runMiddleware(optionalAuthMiddleware);
    expect(nextCalled).toBe(true);
    expect(passedContext).toMatchObject({ user: null, authType: "none" });
  });
});
