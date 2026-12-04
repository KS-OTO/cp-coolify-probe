/**
 * 管理员角色管理 Server Actions 单元测试 — 薄壳（W13-c B1）。
 *
 * 薄壳语义：actions 全部经 serverClient（真中间件链：authMiddleware →
 * auditWriteMiddleware → requirePermission → procedure handler）执行，
 * 业务逻辑单源于 src/server/procedures/roles.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 入参形状映射（UI 旧入参 (id, input) → 契约 { id, ...input }；create 空描述收敛 ""）
 * - 契约错误透传（NOT_FOUND / CONFLICT：保留字与重名归一）
 * - 成功路径按契约 DTO 返回 { ok: true, data }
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
  auth: { api: { getSession: mockWrappedGetSession } },
}));

const mockHasPermission = mock(async () => true);
// roles procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

/** DAL 角色行形状（Date 时间） */
interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  isBuiltin: boolean;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const mockListRoles = mock(async () => [] as RoleRow[]);
const mockPageRoles = mock(async () => ({ items: [] as RoleRow[], total: 0 }));
const mockGetRoleById = mock(async () => null);
const mockCreateRole = mock(async () => null);
const mockUpdateRole = mock(async () => null);
const mockDeleteRoleGuarded = mock(async () => ({ ok: true }) as const);
mock.module("@/data/roles", () => ({
  listRoles: mockListRoles,
  pageRoles: mockPageRoles,
  getRoleById: mockGetRoleById,
  createRole: mockCreateRole,
  updateRole: mockUpdateRole,
  deleteRoleGuarded: mockDeleteRoleGuarded,
}));

mock.module("@/data/profile", () => ({
  // requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）——默认返回有效 admin 档案
  getProfile: mock(async () => ({ banned: false, role: "admin", email: "admin@example.com", name: "Admin" })),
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

// roles.users 的角色归属用户直读（动态 import @/db + @/db/schema/users）——mock select 链
const mockSelectWhereUsers = mock(async () => []);
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: mockSelectWhereUsers,
        }),
      }),
    }),
  },
}));
mock.module("@/db/schema/users", () => ({ users: {} }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const {
  adminListRoles,
  adminListRoleOptions,
  adminGetRole,
  adminCreateRole,
  adminUpdateRole,
  adminDeleteRole,
  adminListRoleUsers,
  adminGetPermissionTree,
} = await import("./roles");

const isoDate = "2026-01-01T00:00:00.000Z";

/** DAL 角色行形状（Date 时间） */
function makeRoleRow(overrides: Partial<RoleRow> = {}): RoleRow {
  return {
    id: "role-1",
    name: "编辑",
    description: null,
    permissions: [] as string[],
    isBuiltin: false,
    enabled: true,
    createdAt: new Date(isoDate),
    updatedAt: new Date(isoDate),
    ...overrides,
  };
}

/** 契约角色 DTO 形状（procedure toRoleOutput 出参，ISO 字符串时间） */
function roleDto(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "role-1",
    name: "编辑",
    description: "",
    permissions: [],
    isBuiltin: false,
    enabled: true,
    createdAt: isoDate,
    updatedAt: isoDate,
    ...overrides,
  };
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockListRoles.mockReset();
  mockPageRoles.mockReset();
  mockGetRoleById.mockReset();
  mockCreateRole.mockReset();
  mockUpdateRole.mockReset();
  mockDeleteRoleGuarded.mockReset();
  mockSelectWhereUsers.mockReset();

  // 默认：管理员已登录且拥有全部权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockListRoles.mockResolvedValue([]);
  mockPageRoles.mockResolvedValue({ items: [], total: 0 });
  mockGetRoleById.mockResolvedValue(null);
  mockCreateRole.mockResolvedValue(null);
  mockUpdateRole.mockResolvedValue(null);
  mockDeleteRoleGuarded.mockResolvedValue({ ok: true } as const);
  mockSelectWhereUsers.mockResolvedValue([]);
});

describe("roles Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminListRoles → serverClient.roles.list", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminListRoles();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("无 roles.view 权限时返回 FORBIDDEN", async () => {
      mockHasPermission.mockResolvedValue(false);

      const result = await adminListRoles();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
    });

    it("成功时返回契约角色分页（Date 收敛 ISO、空值收敛）", async () => {
      mockPageRoles.mockResolvedValue({ items: [makeRoleRow()], total: 1 });

      const result = await adminListRoles();

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ items: [roleDto()], total: 1 });
      expect(mockPageRoles).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });
    });

    it("分页入参收敛（非法值回落默认、上限夹取）", async () => {
      const result = await adminListRoles({ page: 0, pageSize: 999 });

      expect(result.ok).toBe(true);
      expect(mockPageRoles).toHaveBeenLastCalledWith({ page: 1, pageSize: 100 });
    });

    it("DAL 抛错时返回 INTERNAL_ERROR", async () => {
      mockPageRoles.mockRejectedValue(new Error("boom"));

      const result = await adminListRoles();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminListRoleOptions → serverClient.roles.options", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminListRoleOptions();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("成功时返回全量角色 DTO（供下拉选择）", async () => {
      mockListRoles.mockResolvedValue([makeRoleRow()]);

      const result = await adminListRoleOptions();

      expect(result.ok).toBe(true);
      expect(result.data).toEqual([roleDto()]);
    });
  });

  describe("adminGetRole → serverClient.roles.get", () => {
    it("id 为空返回 VALIDATION_ERROR", async () => {
      const result = await adminGetRole("");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
    });

    it("角色不存在时返回 NOT_FOUND", async () => {
      mockGetRoleById.mockResolvedValue(null);

      const result = await adminGetRole("role-x");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("成功时返回契约角色 DTO", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow({ permissions: ["users.view"] }));

      const result = await adminGetRole("role-1");

      expect(result.ok).toBe(true);
      expect(result.data).toEqual(roleDto({ permissions: ["users.view"] }));
    });
  });

  describe("adminCreateRole → serverClient.roles.create", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminCreateRole({ name: "审核员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("无 roles.create 权限时返回 FORBIDDEN", async () => {
      mockHasPermission.mockResolvedValue(false);

      const result = await adminCreateRole({ name: "审核员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
    });

    it("预置角色名返回 CONFLICT（契约归一保留字，原 ROLE_NAME_RESERVED 收敛）", async () => {
      const result = await adminCreateRole({ name: "admin" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(mockCreateRole).not.toHaveBeenCalled();
    });

    it("重名返回 CONFLICT", async () => {
      mockListRoles.mockResolvedValue([makeRoleRow({ id: "role-9", name: "审核员" })]);

      const result = await adminCreateRole({ name: "审核员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("成功时空描述收敛为空串并透传权限点", async () => {
      mockCreateRole.mockResolvedValue(makeRoleRow({ permissions: ["users.view"] }));

      const result = await adminCreateRole({ name: "审核员", permissions: ["users.view"] });

      expect(result.ok).toBe(true);
      expect(mockCreateRole).toHaveBeenCalledWith({
        name: "审核员",
        description: "",
        permissions: ["users.view"],
      });
      expect(result.data).toEqual(roleDto({ permissions: ["users.view"] }));
    });
  });

  describe("adminUpdateRole → serverClient.roles.update", () => {
    const customRow = makeRoleRow();

    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminUpdateRole("role-1", { name: "内容审核员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("id 为空返回 VALIDATION_ERROR", async () => {
      const result = await adminUpdateRole("", { name: "内容审核员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
    });

    it("角色不存在时返回 NOT_FOUND", async () => {
      mockGetRoleById.mockResolvedValue(null);

      const result = await adminUpdateRole("role-x", { name: "内容审核员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("预置角色非 enabled 变更返回 FORBIDDEN（锁定由 procedure 接管）", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow({ id: "role-b", name: "admin", isBuiltin: true }));

      const result = await adminUpdateRole("role-b", { name: "超级管理员" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockUpdateRole).not.toHaveBeenCalled();
    });

    it("自定义角色重命名为保留名返回 CONFLICT", async () => {
      mockGetRoleById.mockResolvedValue(customRow);
      mockListRoles.mockResolvedValue([customRow]);

      const result = await adminUpdateRole("role-1", { name: "paid-user" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
    });

    it("成功时按契约形状透传更新字段", async () => {
      mockGetRoleById.mockResolvedValue(customRow);
      mockListRoles.mockResolvedValue([customRow]);
      mockUpdateRole.mockResolvedValue(makeRoleRow({ name: "内容审核员", permissions: ["users.view"] }));

      const result = await adminUpdateRole("role-1", {
        name: "内容审核员",
        permissions: ["users.view"],
      });

      expect(result.ok).toBe(true);
      expect(mockUpdateRole).toHaveBeenCalledWith("role-1", {
        name: "内容审核员",
        permissions: ["users.view"],
      });
      expect(result.data).toEqual(roleDto({ name: "内容审核员", permissions: ["users.view"] }));
    });

    it("预置角色仅切 enabled 成功", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow({ id: "role-b", name: "normal-user", isBuiltin: true }));
      mockUpdateRole.mockResolvedValue(
        makeRoleRow({ id: "role-b", name: "normal-user", isBuiltin: true, enabled: false }),
      );

      const result = await adminUpdateRole("role-b", { enabled: false });

      expect(result.ok).toBe(true);
      expect(mockUpdateRole).toHaveBeenCalledWith("role-b", { enabled: false });
    });
  });

  describe("adminDeleteRole → serverClient.roles.delete", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminDeleteRole("role-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("角色不存在时返回 NOT_FOUND", async () => {
      mockGetRoleById.mockResolvedValue(null);

      const result = await adminDeleteRole("role-x");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("预置角色返回 FORBIDDEN", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow({ name: "admin", isBuiltin: true }));

      const result = await adminDeleteRole("role-b");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockDeleteRoleGuarded).not.toHaveBeenCalled();
    });

    it("角色被占用返回 CONFLICT（原 ROLE_IN_USE 收敛）", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow());
      mockDeleteRoleGuarded.mockResolvedValue({
        ok: false,
        code: "IN_USE",
        detail: "2 个用户",
      } as const);

      const result = await adminDeleteRole("role-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(result.error?.message).toContain("2 个用户");
    });

    it("成功时返回删除的角色 ID", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow());

      const result = await adminDeleteRole("role-1");

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ id: "role-1" });
    });
  });

  describe("adminListRoleUsers → serverClient.roles.users", () => {
    it("角色不存在时返回 NOT_FOUND", async () => {
      mockGetRoleById.mockResolvedValue(null);

      const result = await adminListRoleUsers("role-x");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("成功时返回角色下用户列表", async () => {
      mockGetRoleById.mockResolvedValue(makeRoleRow());
      mockSelectWhereUsers.mockResolvedValue([{ id: "u1", name: "张三", email: "z@example.com", role: "编辑" }]);

      const result = await adminListRoleUsers("role-1");

      expect(result.ok).toBe(true);
      expect(result.data).toEqual([{ id: "u1", name: "张三", email: "z@example.com", role: "编辑" }]);
    });
  });

  describe("adminGetPermissionTree → serverClient.roles.permissions", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminGetPermissionTree();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
    });

    it("成功时返回权限树节点（key/label/group）", async () => {
      const result = await adminGetPermissionTree();

      expect(result.ok).toBe(true);
      const tree = result.data as Array<{ key: string; label: string; group: string }>;
      expect(tree.length).toBeGreaterThan(0);
      expect(tree[0]).toHaveProperty("key");
      expect(tree[0]).toHaveProperty("label");
      expect(tree[0]).toHaveProperty("group");
    });
  });
});
