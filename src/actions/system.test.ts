/**
 * 系统运行状态 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳：真 oRPC 中间件链（authMiddleware → requirePermission → system
 * procedure，DB 探测经 @/db mock），断言 ActionResult 形状与 A09 状态页
 * 消费契约不变。
 *
 * 验收标准：
 * - 未登录返回 UNAUTHORIZED，且不触发 DB 探测
 * - 无 status.view 权限返回 FORBIDDEN，且不触发 DB 探测
 * - 探测成功返回 ok + 完整 SystemStatusData（cache/buildTime/environment
 *   为组合壳拼装，status/uptime/database 来自 system.status procedure）
 * - DB 探测失败返回 error 状态
 * - 未配置 APP_BUILD_TIME 时 buildTime 为 null
 * - DB 挂起时整壳 2.5s 超时降级为 error（P2-8）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { APP_VERSION } from "@/lib/version";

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
    $context: Promise.resolve({ password: { hash: async () => "mocked-hash" } }),
  },
}));

const mockHasPermission = mock(async () => true);
// users/roles 等 procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

// requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）
const mockGetProfile = mock(async () => ({
  banned: false,
  role: "admin",
  email: "admin@example.com",
  name: "Admin",
}));
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

const mockDbExecute = mock(async () => {});
mock.module("@/db", () => ({
  db: { execute: mockDbExecute },
}));
mock.module("drizzle-orm", () => ({
  sql: (strings: TemplateStringsArray) => ({ raw: strings.join("") }),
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
mock.module("@/data/api-keys", () => ({ authenticateApiKey: mock(async () => null) }));

// mock.module 必须先于被 mock 模块加载执行，静态导入会先求值导致拿不到 mock，故必须动态导入
const { adminGetSystemStatus } = await import("./system");

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockGetProfile.mockReset();
  mockDbExecute.mockReset();

  // 默认：管理员已登录、拥有权限点、DB 探测成功
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockGetProfile.mockResolvedValue({
    banned: false,
    role: "admin",
    email: "admin@example.com",
    name: "Admin",
  });
  mockDbExecute.mockResolvedValue(undefined);
  process.env.NODE_ENV = "test";
  process.env.APP_BUILD_TIME = "2026-08-10T00:00:00.000Z";
});

describe("system Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminGetSystemStatus → serverClient.system.status + version", () => {
    it("未登录时返回 UNAUTHORIZED，且不执行 DB 探测", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminGetSystemStatus();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockDbExecute).not.toHaveBeenCalled();
    });

    it("无 status.view 权限返回 FORBIDDEN，且不执行 DB 探测", async () => {
      mockHasPermission.mockResolvedValue(false);

      const result = await adminGetSystemStatus();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockDbExecute).not.toHaveBeenCalled();
    });

    it("DB 探测成功时返回 ok 状态与完整 DTO（组合壳拼装 version 元信息）", async () => {
      const result = await adminGetSystemStatus();

      expect(result.ok).toBe(true);
      expect(result.data?.status).toBe("ok");
      // 版本号唯一来源 version.json（procedure 经 src/lib/version.ts 读取）
      expect(result.data?.version).toBe(APP_VERSION);
      expect(result.data?.environment).toBe("test");
      expect(result.data?.uptime).toBeGreaterThanOrEqual(0);
      expect(result.data?.database.status).toBe("ok");
      expect(typeof result.data?.database.latencyMs).toBe("number");
      expect(result.data?.cache.sessionCacheEnabled).toBe(true);
      expect(result.data?.cache.oauthProviderCached).toBe(true);
      expect(result.data?.buildTime).toBe("2026-08-10T00:00:00.000Z");
      expect(mockDbExecute).toHaveBeenCalledTimes(1);
    });

    it("DB 探测失败时返回 error 状态", async () => {
      mockDbExecute.mockRejectedValue(new Error("db down"));

      const result = await adminGetSystemStatus();

      expect(result.ok).toBe(true);
      expect(result.data?.status).toBe("error");
      expect(result.data?.database.status).toBe("error");
      expect(typeof result.data?.database.latencyMs).toBe("number");
    });

    it("未配置构建时间时 buildTime 为 null", async () => {
      delete process.env.APP_BUILD_TIME;

      const result = await adminGetSystemStatus();

      expect(result.ok).toBe(true);
      expect(result.data?.buildTime).toBeNull();
    });

    it("DB 探测挂起时按整壳超时降级为 error（P2-8：2.5s 内反馈）", async () => {
      // 永不 resolve 的探测 promise（模拟 DB 挂起），驱动 2.5s 超时降级路径
      const { promise } = Promise.withResolvers<void>();
      mockDbExecute.mockImplementation(() => promise);

      const result = await adminGetSystemStatus();

      expect(result.ok).toBe(true);
      expect(result.data?.status).toBe("error");
      expect(result.data?.database.status).toBe("error");
      expect(result.data?.database.latencyMs).toBeGreaterThanOrEqual(2400);
    }, 10_000);
  });
});
