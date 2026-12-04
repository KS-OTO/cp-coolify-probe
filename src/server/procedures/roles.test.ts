/**
 * Roles oRPC Procedure 测试（契约 §7.2.2）
 *
 * - 认证：未登录 → 401
 * - 权限：roles.* 全部为 Admin 专属（S1 收紧，防管理数据泄露）；delete 另有内置名保护
 * - 行为：create/update 权限过滤（非 admin 仅可授予 USER_GRANTABLE 子集）、
 *   重名 → CONFLICT、内置角色不可删、占用 → CONFLICT
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

// 常量透传原模块（mock 仅替换 hasPermission 行为；被测模块静态导入这些常量）
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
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

const mockListRoles = mock(async () => []);
const mockPageRoles = mock(async () => ({ items: [], total: 0 }));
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

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const { call } = await import("@orpc/server");
const { roles } = await import("./roles");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

const sampleRole = {
  id: "r1",
  name: "editor",
  description: "编辑者",
  permissions: ["users.view", "users.edit"],
  isBuiltin: false,
  enabled: true,
  createdAt: new Date(isoDate),
  updatedAt: new Date(isoDate),
};

function sessionUser(role: string) {
  return { id: "u1", email: "alice@example.com", name: "Alice", role };
}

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
    path: ["roles", "list"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockListRoles.mockReset();
  mockPageRoles.mockReset();
  mockGetRoleById.mockReset();
  mockCreateRole.mockReset();
  mockUpdateRole.mockReset();
  mockDeleteRoleGuarded.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListRoles.mockResolvedValue([]);
  mockPageRoles.mockResolvedValue({ items: [], total: 0 });
  mockGetRoleById.mockResolvedValue(null);
  mockCreateRole.mockResolvedValue(null);
  mockUpdateRole.mockResolvedValue(null);
  mockDeleteRoleGuarded.mockResolvedValue({ ok: true } as const);
});

describe("roles.list / options / get", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(roles.list, {}, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧：roles.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockPageRoles.mockResolvedValue({ items: [sampleRole], total: 1 });

    await expect(callProc(roles.list, {}, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockPageRoles).not.toHaveBeenCalled();
  });

  it("admin 可访问 list：分页入参透传 DAL，DTO 序列化", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockPageRoles.mockResolvedValue({ items: [sampleRole], total: 42 });

    const out = await callProc(roles.list, { page: 2, pageSize: 10 }, "admin");
    expect(mockPageRoles).toHaveBeenCalledWith({ page: 2, pageSize: 10 });
    expect(out.total).toBe(42);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({
      id: "r1",
      description: "编辑者",
      isBuiltin: false,
      enabled: true,
      createdAt: isoDate,
    });
  });

  it("get 角色不存在 → 404（admin）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(null);

    await expect(callProc(roles.get, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("roles.create", () => {
  it("user 角色 → 403 FORBIDDEN（P0-1 修复：roles.create 回归 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(
      callProc(roles.create, { name: "editor", description: "编辑", permissions: ["users.view"] }, "normal-user"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCreateRole).not.toHaveBeenCalled();
  });

  it("admin 操作者可分配全部权限点", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListRoles.mockResolvedValue([]);
    mockCreateRole.mockResolvedValue(sampleRole);

    await callProc(
      roles.create,
      { name: "editor", description: "编辑", permissions: ["users.view", "users.delete", "status.view"] },
      "admin",
    );
    expect(mockCreateRole).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: ["users.view", "users.delete", "status.view"] }),
    );
  });

  it("包含未知权限点 → 422 VALIDATION_ERROR 且不落库（不静默丢弃）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListRoles.mockResolvedValue([]);

    await expect(
      callProc(
        roles.create,
        { name: "editor", description: "编辑", permissions: ["users.view", "users.explode"] },
        "admin",
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mockCreateRole).not.toHaveBeenCalled();
  });

  it("重复权限点去重后落库", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListRoles.mockResolvedValue([]);
    mockCreateRole.mockResolvedValue(sampleRole);

    await callProc(
      roles.create,
      { name: "editor", description: "编辑", permissions: ["users.view", "users.view"] },
      "admin",
    );
    expect(mockCreateRole).toHaveBeenCalledWith(expect.objectContaining({ permissions: ["users.view"] }));
  });

  it("角色名已存在 → 409 CONFLICT", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockListRoles.mockResolvedValue([sampleRole]);

    await expect(callProc(roles.create, { name: "editor", description: "x" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("roles.update", () => {
  it("目标不存在 → 404", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(null);

    await expect(callProc(roles.update, { id: "gone", name: "x" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("重名冲突（他人占用）→ 409", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);
    mockListRoles.mockResolvedValue([{ ...sampleRole, id: "r2", name: "taken" }]);

    await expect(callProc(roles.update, { id: "r1", name: "taken" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("admin 更新权限时保留全部权限点（含 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);
    mockUpdateRole.mockResolvedValue(sampleRole);

    await callProc(roles.update, { id: "r1", permissions: ["users.view", "users.delete"] }, "admin");
    expect(mockUpdateRole).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ permissions: ["users.view", "users.delete"] }),
    );
  });

  it("更新时含未知权限点 → 422 且不写入（防「保存成功但权限未生效」）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);

    await expect(
      callProc(roles.update, { id: "r1", permissions: ["users.view", "nope.nope"] }, "admin"),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mockUpdateRole).not.toHaveBeenCalled();
  });

  it("无变更字段时直接返回现有角色（不调用 updateRole）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);

    const out = await callProc(roles.update, { id: "r1" }, "admin");
    expect(mockUpdateRole).not.toHaveBeenCalled();
    expect(out).toMatchObject({ id: "r1" });
  });
});

describe("roles.delete（Admin 专属）", () => {
  it("user 角色 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(roles.delete, { id: "r1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("内置角色（admin/user）不可删除 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue({ ...sampleRole, name: "admin" });

    await expect(callProc(roles.delete, { id: "r1" }, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockDeleteRoleGuarded).not.toHaveBeenCalled();
  });

  it("角色被用户占用 → 409 CONFLICT（OCR-B1 事务内引用判定）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);
    mockDeleteRoleGuarded.mockResolvedValue({ ok: false, code: "IN_USE", detail: "被用户占用" } as const);

    await expect(callProc(roles.delete, { id: "r1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("admin 删除成功且无响应体", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);

    await expect(callProc(roles.delete, { id: "r1" }, "admin")).resolves.toBeUndefined();
    expect(mockDeleteRoleGuarded).toHaveBeenCalledWith("r1");
  });
});

describe("roles.users / permissions", () => {
  it("users 返回角色下用户列表（真实 db 链，admin）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetRoleById.mockResolvedValue(sampleRole);

    const chain = {
      from: mock(() => chain),
      where: mock(() => chain),
      orderBy: mock(async () => [{ id: "u1", name: "Alice", email: "a@example.com", role: "user" }]),
    };
    mock.module("@/db", () => ({ db: { select: mock(() => chain) } }));

    const out = await callProc(roles.users, { id: "r1" }, "admin");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "u1", role: "user" });
  });

  it("permissions 返回 28 项权限树（users.view 在列，含 group，admin）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });

    const out = await callProc(roles.permissions, undefined, "admin");
    expect(out).toHaveLength(28);
    expect(out).toContainEqual({ key: "users.view", label: "查看用户列表", group: "users" });
    expect(out).toContainEqual({ key: "status.view", label: "查看运行状态", group: "status" });
    expect(out).toContainEqual({
      key: "content.manage",
      label: "内容运营管理（Banner/公告）",
      group: "content",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(roles.users, { id: "r1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(callProc(roles.permissions, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
