/**
 * 管理员审计日志 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：actions 全部经 serverClient（真中间件链：authMiddleware →
 * requirePermission("audit.view") → procedure handler）执行，
 * 业务逻辑单源于 src/server/procedures/audit.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约校验错误映射（BAD_REQUEST）
 * - 入参透传与结果包装（ActionResult，data 形状 { items, total, page, pageSize }）
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

// roles 等 procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));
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
  auth: { api: { getSession: mockWrappedGetSession } },
}));

const mockGetProfile = mock(async () => null);
mock.module("@/data/profile", () => ({
  // requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）
  getProfile: mockGetProfile,
  forceLogoutUser: mock(async () => 0),
  listUserSessionsForAdmin: mock(async () => []),
}));

const isoDate = "2026-01-01T00:00:00.000Z";

const loginRow = {
  id: "log1",
  userId: "u1",
  email: "alice@example.com",
  ip: "127.0.0.1",
  userAgent: "bun-test",
  result: "success",
  failReason: null,
  createdAt: new Date(isoDate),
};

const operationRow = {
  id: "op1",
  userId: "u1",
  userName: "Alice",
  operationType: "CREATE",
  targetResource: "users",
  targetId: "u2",
  summary: null,
  ip: "127.0.0.1",
  requestId: "00000000-0000-4000-8000-000000000001",
  actorRole: "admin",
  status: "success",
  errorCode: null,
  metadata: null,
  source: "orpc",
  createdAt: new Date(isoDate),
};

/** 构造 db 链：select().from().where().orderBy().limit().offset() + $count */
function makeDbMock(items: unknown[], total: number, distinctTypes: string[] = []) {
  const chain = {
    from: mock(() => chain),
    where: mock(() => chain),
    orderBy: mock(() => chain),
    limit: mock(() => chain),
    offset: mock(async () => items),
  };
  const selectMock = mock(() => chain);
  const countMock = mock(async () => total);
  const distinctChain = { from: async () => distinctTypes.map((operationType) => ({ operationType })) };
  const selectDistinctMock = mock(() => distinctChain);
  mock.module("@/db", () => ({
    db: { select: selectMock, selectDistinct: selectDistinctMock, $count: countMock },
  }));
  return { chain, selectMock, countMock, selectDistinctMock };
}

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const { adminListLoginLogs, adminListOperationLogs } = await import("./audit");

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockHasPermission.mockReset();

  // 默认：管理员已登录且拥有 audit.view 权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockGetProfile.mockResolvedValue({ id: "admin-1", role: "admin", banned: false });
  mockHasPermission.mockResolvedValue(true);
});

describe("audit Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminListLoginLogs → serverClient.audit.loginLogs", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });
      const { selectMock } = makeDbMock([], 0);

      const result = await adminListLoginLogs({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(selectMock).not.toHaveBeenCalled();
    });

    it("user 角色返回 FORBIDDEN（audit.view 为 Admin 专属）", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "u1", role: "normal-user" } });
      mockHasPermission.mockResolvedValue(false);
      mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user", banned: false });
      const { selectMock } = makeDbMock([], 0);

      const result = await adminListLoginLogs({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(selectMock).not.toHaveBeenCalled();
    });

    it("非法分页参数返回 BAD_REQUEST（契约校验接管）", async () => {
      makeDbMock([], 0);

      const result = await adminListLoginLogs({ page: 0 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
    });

    it("page/pageSize 缺省时契约默认 1/20", async () => {
      const { chain } = makeDbMock([loginRow], 1);

      const result = await adminListLoginLogs({});

      expect(result.ok).toBe(true);
      expect(chain.limit).toHaveBeenCalledWith(20);
      expect(chain.offset).toHaveBeenCalledWith(0);
      expect(result.data).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    });

    it("合法入参透传并返回 { ok: true, data }", async () => {
      const { chain } = makeDbMock([loginRow], 1);

      const result = await adminListLoginLogs({ page: 2, pageSize: 50, userId: "u1" });

      expect(result.ok).toBe(true);
      expect(chain.limit).toHaveBeenCalledWith(50);
      expect(chain.offset).toHaveBeenCalledWith(50);
      expect(result.data).toMatchObject({
        items: [{ id: "log1", email: "alice@example.com", result: "success", createdAt: isoDate }],
        total: 1,
        page: 2,
        pageSize: 50,
      });
    });

    it("数据层抛错返回 INTERNAL_ERROR", async () => {
      mock.module("@/db", () => ({
        db: {
          select: () => {
            throw new Error("db down");
          },
          $count: async () => 0,
        },
      }));

      const result = await adminListLoginLogs({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminListOperationLogs → serverClient.audit.operationLogs", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });
      const { selectMock } = makeDbMock([], 0);

      const result = await adminListOperationLogs({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(selectMock).not.toHaveBeenCalled();
    });

    it("user 角色返回 FORBIDDEN（audit.view 为 Admin 专属）", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "u1", role: "normal-user" } });
      mockHasPermission.mockResolvedValue(false);
      mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user", banned: false });
      const { selectMock } = makeDbMock([], 0);

      const result = await adminListOperationLogs({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(selectMock).not.toHaveBeenCalled();
    });

    it("非法分页参数返回 BAD_REQUEST（契约校验接管）", async () => {
      makeDbMock([], 0);

      const result = await adminListOperationLogs({ page: -1 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
    });

    it("page/pageSize 缺省时契约默认 1/20", async () => {
      const { chain } = makeDbMock([], 0);

      const result = await adminListOperationLogs({});

      expect(result.ok).toBe(true);
      expect(chain.limit).toHaveBeenCalledWith(20);
      expect(chain.offset).toHaveBeenCalledWith(0);
    });

    it("合法入参透传并返回 { ok: true, data }", async () => {
      const { chain } = makeDbMock([operationRow], 1);

      const result = await adminListOperationLogs({ page: 3, pageSize: 10, userId: "u1" });

      expect(result.ok).toBe(true);
      expect(chain.limit).toHaveBeenCalledWith(10);
      expect(chain.offset).toHaveBeenCalledWith(20);
      expect(result.data).toMatchObject({
        items: [{ id: "op1", userName: "Alice", operationType: "CREATE", createdAt: isoDate }],
        total: 1,
        page: 3,
        pageSize: 10,
      });
    });

    it("数据层抛错返回 INTERNAL_ERROR", async () => {
      mock.module("@/db", () => ({
        db: {
          select: () => {
            throw new Error("db down");
          },
          $count: async () => 0,
        },
      }));

      const result = await adminListOperationLogs({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });
});
