/**
 * `adminUpdateRolePermissions` 单元测试（从 roles.test.ts 拆出：文件 ≤500 行）。
 *
 * 覆盖本壳新增的入参校验（契约权限点白名单）与调用形状；鉴权/锁定/审计
 * 仍由真 oRPC 中间件链（roles procedure）负责。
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

const mockGetRoleById = mock(async () => null as RoleRow | null);
const mockUpdateRole = mock(async () => null as RoleRow | null);
mock.module("@/data/roles", () => ({
  listRoles: mock(async () => []),
  getRoleById: mockGetRoleById,
  createRole: mock(async () => null),
  updateRole: mockUpdateRole,
  deleteRoleGuarded: mock(async () => ({ ok: true }) as const),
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
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: mock(async () => []),
        }),
      }),
    }),
  },
}));
mock.module("@/db/schema/users", () => ({ users: {} }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const { adminUpdateRolePermissions } = await import("./roles");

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

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockGetRoleById.mockReset();
  mockUpdateRole.mockReset();
  mockInsertOperationLog.mockReset();

  // 默认：管理员已登录且拥有全部权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockGetRoleById.mockResolvedValue(null);
  mockUpdateRole.mockResolvedValue(null);
});

describe("adminUpdateRolePermissions → serverClient.roles.update", () => {
  it("合法权限点写入成功并回读契约 DTO", async () => {
    mockGetRoleById.mockResolvedValue(makeRoleRow());
    mockUpdateRole.mockResolvedValue(makeRoleRow({ permissions: ["users.view", "users.detail"] }));

    const result = await adminUpdateRolePermissions({
      roleId: "role-1",
      permissions: ["users.view", "users.detail"],
    });

    expect(result.ok).toBe(true);
    expect(mockUpdateRole).toHaveBeenCalledWith("role-1", {
      permissions: ["users.view", "users.detail"],
    });
    expect(result.data).toMatchObject({
      permissions: ["users.view", "users.detail"],
    });
  });

  it("未知权限点时返回 VALIDATION_ERROR 且不写库", async () => {
    const result = await adminUpdateRolePermissions({
      roleId: "role-1",
      permissions: ["users.view", "users.root"],
    });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("VALIDATION_ERROR");
    // 模糊文案不回显非法 key（防探测权限目录）
    expect(result.error?.message).not.toContain("users.root");
    expect(mockUpdateRole).not.toHaveBeenCalled();
  });

  it("admin 预置角色拒绝保存（FORBIDDEN）", async () => {
    mockGetRoleById.mockResolvedValue(makeRoleRow({ name: "admin", isBuiltin: true }));

    const result = await adminUpdateRolePermissions({
      roleId: "role-1",
      permissions: ["users.view"],
    });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("FORBIDDEN");
    expect(mockUpdateRole).not.toHaveBeenCalled();
  });
});
