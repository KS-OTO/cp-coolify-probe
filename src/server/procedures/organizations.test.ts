/**
 * Organizations oRPC Procedure 测试（契约 §7.2.3）
 *
 * - 认证：未登录 → 401
 * - 权限：view/create/edit/delete 均为 Admin 专属（S1 收紧）→ user 角色 403
 * - 行为：tree 递归挂接（孤儿归顶层）、create 父组织校验、
 *   delete 子组织占用 → CONFLICT
 * - **写路径口径（A-02/A-19）**：procedure 只把入参与操作者凭据交给 DAL 的官方
 *   端点封装（`createOrganization(actor, input)` 等），本文件断言「传给 DAL 的
 *   actor/input 形状」与「官方错误 → oRPC 错误码映射」，不关心 SQL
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

const mockListOrganizations = mock(async () => []);
const mockGetOrganizationById = mock(async () => null);
const mockCreateOrganization = mock(async () => null);
const mockUpdateOrganization = mock(async () => null);
const mockDeleteOrganization = mock(async () => true);
const mockListOrganizationMembers = mock(async () => []);
const mockListOrganizationInvitations = mock(async () => []);
const mockFindUserIdByEmail = mock(async (): string | null => null);
const mockAddOrganizationMember = mock(async () => null);
const mockRemoveOrganizationMember = mock(async () => undefined);
const mockUpdateOrganizationMemberRole = mock(async () => undefined);
const mockInviteOrganizationMember = mock(async () => null);
const mockCancelOrganizationInvitation = mock(async () => undefined);

mock.module("@/data/organizations", () => ({
  listOrganizations: mockListOrganizations,
  getOrganizationById: mockGetOrganizationById,
  createOrganization: mockCreateOrganization,
  updateOrganization: mockUpdateOrganization,
  deleteOrganization: mockDeleteOrganization,
}));

// 成员 / 邀请写读在独立 DAL 模块（organizations-members.ts）——procedure 按模块取数
mock.module("@/data/organizations-members", () => ({
  listOrganizationMembers: mockListOrganizationMembers,
  listOrganizationInvitations: mockListOrganizationInvitations,
  findUserIdByEmail: mockFindUserIdByEmail,
  addOrganizationMember: mockAddOrganizationMember,
  removeOrganizationMember: mockRemoveOrganizationMember,
  updateOrganizationMemberRole: mockUpdateOrganizationMemberRole,
  inviteOrganizationMember: mockInviteOrganizationMember,
  cancelOrganizationInvitation: mockCancelOrganizationInvitation,
}));

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const { call } = await import("@orpc/server");
const { organizations } = await import("./organizations");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

/** 测试用组织行（procedure 只消费 DTO 字段） */
interface OrgRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  memberCount: number;
  createdAt: Date;
  updatedAt: Date;
}

function org(id: string, name: string, parentId: string | null, memberCount = 0): OrgRow {
  return {
    id,
    name,
    slug: `slug-${id}`,
    description: null,
    parentId,
    memberCount,
    createdAt: new Date(isoDate),
    updatedAt: new Date(isoDate),
  };
}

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
    path: ["organizations", "list"],
  });
}

/** 以 admin 身份调用（多数用例的前置） */
function asAdmin() {
  mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
  mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
}

/** better-auth APIError 形状（status + body.code/message） */
function apiError(status: number, code: string) {
  const error = new Error(code) as Error & {
    status: number;
    body: { code: string; message: string };
  };
  error.status = status;
  error.body = { code, message: code };
  return error;
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockListOrganizations.mockReset();
  mockGetOrganizationById.mockReset();
  mockCreateOrganization.mockReset();
  mockUpdateOrganization.mockReset();
  mockDeleteOrganization.mockReset();
  mockListOrganizationMembers.mockReset();
  mockListOrganizationInvitations.mockReset();
  mockFindUserIdByEmail.mockReset();
  mockAddOrganizationMember.mockReset();
  mockRemoveOrganizationMember.mockReset();
  mockUpdateOrganizationMemberRole.mockReset();
  mockInviteOrganizationMember.mockReset();
  mockCancelOrganizationInvitation.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListOrganizations.mockResolvedValue([]);
  mockGetOrganizationById.mockResolvedValue(null);
  mockCreateOrganization.mockResolvedValue(null);
  mockUpdateOrganization.mockResolvedValue(null);
  mockDeleteOrganization.mockResolvedValue(true);
  mockListOrganizationMembers.mockResolvedValue([]);
  mockListOrganizationInvitations.mockResolvedValue([]);
  mockFindUserIdByEmail.mockResolvedValue(null);
  mockAddOrganizationMember.mockResolvedValue(null);
  mockRemoveOrganizationMember.mockResolvedValue(undefined);
  mockUpdateOrganizationMemberRole.mockResolvedValue(undefined);
  mockInviteOrganizationMember.mockResolvedValue(null);
  mockCancelOrganizationInvitation.mockResolvedValue(undefined);
});

describe("organizations.tree", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(organizations.tree, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧：organizations.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockListOrganizations.mockResolvedValue([org("o1", "总部", null)]);

    await expect(callProc(organizations.tree, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockListOrganizations).not.toHaveBeenCalled();
  });

  it("按 parentId 递归挂接子节点", async () => {
    asAdmin();
    mockListOrganizations.mockResolvedValue([
      org("o1", "总部", null),
      org("o2", "研发部", "o1"),
      org("o3", "前端组", "o2"),
    ]);

    const out = await callProc(organizations.tree, undefined, "admin");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "o1", children: [{ id: "o2" }] });
    expect(out[0].children[0].children[0].id).toBe("o3");
  });

  it("孤儿节点（父组织缺失）归入顶层", async () => {
    asAdmin();
    mockListOrganizations.mockResolvedValue([org("o1", "独立部", "missing-parent")]);

    const out = await callProc(organizations.tree, undefined, "admin");
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("o1");
  });
});

describe("organizations.get / create / update", () => {
  it("user → 403 FORBIDDEN（S1 收紧：organizations.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));

    await expect(callProc(organizations.get, { id: "o1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockGetOrganizationById).not.toHaveBeenCalled();
  });

  it("get 组织不存在 → 404", async () => {
    asAdmin();
    await expect(callProc(organizations.get, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("get 返回详情（slug 透传，memberCount 空值收敛为 0）", async () => {
    asAdmin();
    const found = { ...org("o1", "总部", null, 5), memberCount: null };
    mockGetOrganizationById.mockResolvedValue(found);

    await expect(callProc(organizations.get, { id: "o1" }, "admin")).resolves.toMatchObject({
      id: "o1",
      slug: "slug-o1",
      memberCount: 0,
      createdAt: isoDate,
    });
  });

  it("create 带 parentId 时校验父组织存在", async () => {
    asAdmin();
    await expect(
      callProc(organizations.create, { name: "研发部", parentId: "missing" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mockCreateOrganization).not.toHaveBeenCalled();
  });

  it("create 走官方 system action 封装（actor=操作者，不自动发 session）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockCreateOrganization.mockResolvedValue(org("o2", "研发部", "o1", 1));

    const out = await callProc(organizations.create, { name: "研发部", parentId: "o1" }, "admin");

    const [actor, input] = mockCreateOrganization.mock.calls[0] as [
      { userId: string; headers: Headers },
      Record<string, unknown>,
    ];
    expect(actor.userId).toBe("u1");
    expect(input).toEqual({
      name: "研发部",
      description: undefined,
      parentId: "o1",
      initialAdminUserId: undefined,
    });
    // A-02 验收：member 计数 = 1（owner 由官方端点写入，DAL 回读）
    expect(out).toMatchObject({ id: "o2", parentId: "o1", memberCount: 1 });
  });

  it("create 指定初始管理员：按邮箱解析 userId 后交给官方端点", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockFindUserIdByEmail.mockResolvedValue("u-owner-2");
    mockCreateOrganization.mockResolvedValue(org("o2", "研发部", null, 2));

    await callProc(organizations.create, { name: "研发部", initialAdminEmail: "Owner2@Acme.test" }, "admin");

    expect(mockFindUserIdByEmail).toHaveBeenCalledWith("Owner2@Acme.test");
    const [, input] = mockCreateOrganization.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(input.initialAdminUserId).toBe("u-owner-2");
  });

  it("create 初始管理员邮箱未注册 → 404 且不建组织", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    await expect(
      callProc(organizations.create, { name: "x", initialAdminEmail: "ghost@acme.test" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mockCreateOrganization).not.toHaveBeenCalled();
  });

  it("user 角色 → 403（P0-1 修复：organizations.create/edit 回归 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(organizations.create, { name: "研发部" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(callProc(organizations.update, { id: "o1", name: "x" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("update 目标不存在 → 404；无变更字段直接返回现有", async () => {
    asAdmin();
    await expect(callProc(organizations.update, { id: "gone", name: "x" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    const out = await callProc(organizations.update, { id: "o1" }, "admin");
    expect(mockUpdateOrganization).not.toHaveBeenCalled();
    expect(out).toMatchObject({ id: "o1" });
  });

  it("update 透传 name/description（含操作者凭据）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockUpdateOrganization.mockResolvedValue(org("o1", "新总部", null));

    await callProc(organizations.update, { id: "o1", name: "新总部" }, "admin");

    const [actor, id, input] = mockUpdateOrganization.mock.calls[0] as [
      { userId: string },
      string,
      Record<string, unknown>,
    ];
    expect(actor.userId).toBe("u1");
    expect(id).toBe("o1");
    expect(input).toEqual({ name: "新总部", description: undefined, parentId: undefined });
  });

  it("update 官方端点冲突错误 → CONFLICT", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockUpdateOrganization.mockRejectedValue(apiError(400, "ORGANIZATION_ALREADY_EXISTS"));

    await expect(callProc(organizations.update, { id: "o1", name: "重名" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("update parentId=null → 提升为根，透传 null（不发环检测）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o2", "华东", "o1"));
    mockUpdateOrganization.mockResolvedValue(org("o2", "华东", null));

    await expect(callProc(organizations.update, { id: "o2", parentId: null }, "admin")).resolves.toMatchObject({
      id: "o2",
      parentId: null,
    });

    const [, id, input] = mockUpdateOrganization.mock.calls[0] as [unknown, string, Record<string, unknown>];
    expect(id).toBe("o2");
    expect(input).toEqual({ name: undefined, description: undefined, parentId: null });
  });

  it("update parentId 指向自身 → 409 CONFLICT，不调官方端点", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));

    await expect(callProc(organizations.update, { id: "o1", parentId: "o1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mockUpdateOrganization).not.toHaveBeenCalled();
  });

  it("update parentId 指向直接子组织 → 409 CONFLICT", async () => {
    asAdmin();
    const byId: Record<string, OrgRow> = {
      o1: org("o1", "总部", null),
      o2: org("o2", "华东", "o1"),
    };
    mockGetOrganizationById.mockImplementation(async (id: string) => byId[id] ?? null);
    await expect(callProc(organizations.update, { id: "o1", parentId: "o2" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mockUpdateOrganization).not.toHaveBeenCalled();
  });

  it("update parentId 指向深层后代 → 409 CONFLICT（沿 parent 链向上走）", async () => {
    asAdmin();
    const byId: Record<string, OrgRow> = {
      o1: org("o1", "总部", null),
      o2: org("o2", "华东", "o1"),
      o3: org("o3", "前端组", "o2"),
    };
    mockGetOrganizationById.mockImplementation(async (id: string) => byId[id] ?? null);

    await expect(callProc(organizations.update, { id: "o1", parentId: "o3" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mockUpdateOrganization).not.toHaveBeenCalled();
  });

  it("update 合法移动（目标不在自己的后代链）→ 透传 parentId", async () => {
    asAdmin();
    const byId: Record<string, OrgRow> = {
      o1: org("o1", "总部", null),
      o2: org("o2", "华东", "o1"),
      o3: org("o3", "独立部", null),
    };
    mockGetOrganizationById.mockImplementation(async (id: string) => byId[id] ?? null);
    mockUpdateOrganization.mockResolvedValue(org("o3", "独立部", "o2"));

    await expect(callProc(organizations.update, { id: "o3", parentId: "o2" }, "admin")).resolves.toMatchObject({
      id: "o3",
      parentId: "o2",
    });

    const [, , input] = mockUpdateOrganization.mock.calls[0] as [unknown, string, Record<string, unknown>];
    expect(input).toMatchObject({ parentId: "o2" });
  });

  it("update 目标父组织不存在 → 404 且不调官方端点", async () => {
    asAdmin();
    mockGetOrganizationById.mockImplementation(async (id: string) => (id === "o1" ? org("o1", "总部", null) : null));

    await expect(callProc(organizations.update, { id: "o1", parentId: "ghost" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(mockUpdateOrganization).not.toHaveBeenCalled();
  });

  it("update parent 链成环（数据损坏）→ 409 且不死循环（链长上限）", async () => {
    asAdmin();
    const byId: Record<string, OrgRow> = {
      o1: org("o1", "总部", null),
      p1: org("p1", "环甲", "p2"),
      p2: org("p2", "环乙", "p1"),
    };
    mockGetOrganizationById.mockImplementation(async (id: string) => byId[id] ?? null);

    await expect(callProc(organizations.update, { id: "o1", parentId: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mockUpdateOrganization).not.toHaveBeenCalled();
  });
});

describe("organizations.delete（Admin 专属）", () => {
  it("user 角色 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(organizations.delete, { id: "o1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("存在子组织 → 409 CONFLICT", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockListOrganizations.mockResolvedValue([org("o1", "总部", null), org("o2", "子", "o1")]);

    await expect(callProc(organizations.delete, { id: "o1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mockDeleteOrganization).not.toHaveBeenCalled();
  });

  it("存在非所有者成员 → 409 CONFLICT（fail-closed：先转移成员）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 3));
    mockListOrganizationMembers.mockResolvedValue([
      { memberId: "m1", id: "u1", name: "Admin", email: null, role: "owner" },
      { memberId: "m2", id: "u2", name: "Bob", email: null, role: "member" },
    ]);
    mockListOrganizations.mockResolvedValue([org("o1", "总部", null, 3)]);

    await expect(callProc(organizations.delete, { id: "o1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mockDeleteOrganization).not.toHaveBeenCalled();
  });

  it("仅所有者成员 → 允许删除（owner 随组织一并清理）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 1));
    mockListOrganizationMembers.mockResolvedValue([
      { memberId: "m1", id: "u1", name: "Admin", email: null, role: "owner" },
    ]);
    mockListOrganizations.mockResolvedValue([org("o1", "总部", null, 1)]);

    await expect(callProc(organizations.delete, { id: "o1" }, "admin")).resolves.toBeUndefined();
    expect(mockDeleteOrganization).toHaveBeenCalledWith({ userId: "u1", headers: expect.any(Headers) }, "o1");
  });

  it("空组织（无子组织、无成员）→ 走官方删除", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 0));
    mockListOrganizations.mockResolvedValue([org("o1", "总部", null, 0)]);

    await expect(callProc(organizations.delete, { id: "o1" }, "admin")).resolves.toBeUndefined();
    expect(mockDeleteOrganization).toHaveBeenCalledWith({ userId: "u1", headers: expect.any(Headers) }, "o1");
  });

  it("update：无错误码但 HTTP 401/403 → FORBIDDEN；无码 400 → BAD_REQUEST", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockUpdateOrganization.mockRejectedValueOnce(apiError(401, ""));
    await expect(callProc(organizations.update, { id: "o1", name: "x" }, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    mockUpdateOrganization.mockRejectedValueOnce(apiError(500, "UNEXPECTED"));
    await expect(callProc(organizations.update, { id: "o1", name: "x" }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("delete 官方删除被拒（非成员/权限不足）→ FORBIDDEN", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockDeleteOrganization.mockRejectedValue(apiError(403, "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION"));

    await expect(callProc(organizations.delete, { id: "o1" }, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("organizations.members", () => {
  it("user → 403 FORBIDDEN（S1 收紧：organizations.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));

    await expect(callProc(organizations.members, { id: "o1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockGetOrganizationById).not.toHaveBeenCalled();
  });

  it("组织不存在 → 404 且不查成员", async () => {
    asAdmin();
    await expect(callProc(organizations.members, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(mockListOrganizationMembers).not.toHaveBeenCalled();
  });

  it("返回 member 表真实成员行（id/memberId/name/email/role 透传）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 2));
    mockListOrganizationMembers.mockResolvedValue([
      { memberId: "m2", id: "u2", name: "Alice", email: "alice@example.com", role: "owner" },
      { memberId: "m3", id: "u3", name: "Bob", email: null, role: "member" },
    ]);

    const out = await callProc(organizations.members, { id: "o1" }, "admin");

    expect(mockListOrganizationMembers).toHaveBeenCalledWith("o1");
    expect(out).toEqual([
      { memberId: "m2", id: "u2", name: "Alice", email: "alice@example.com", role: "owner" },
      { memberId: "m3", id: "u3", name: "Bob", email: null, role: "member" },
    ]);
  });
});

describe("organizations.memberAdd / memberRemove / memberRole（A-19）", () => {
  it("memberAdd：邮箱解析为用户后调官方 addMember 封装", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 1));
    mockFindUserIdByEmail.mockResolvedValue("u7");
    mockAddOrganizationMember.mockResolvedValue({
      memberId: "m7",
      id: "u7",
      name: "Carol",
      email: "carol@example.com",
      role: "admin",
    });

    const out = await callProc(
      organizations.memberAdd,
      { id: "o1", email: "carol@example.com", role: "admin" },
      "admin",
    );

    expect(mockAddOrganizationMember).toHaveBeenCalledWith({
      organizationId: "o1",
      userId: "u7",
      role: "admin",
    });
    expect(out).toMatchObject({ memberId: "m7", role: "admin" });
  });

  it("memberAdd：邮箱未注册 → 404；组织不存在 → 404", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    await expect(
      callProc(organizations.memberAdd, { id: "o1", email: "ghost@x.test", role: "member" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    mockGetOrganizationById.mockResolvedValue(null);
    await expect(
      callProc(organizations.memberAdd, { id: "gone", email: "a@x.test", role: "member" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("memberAdd：官方重复成员错误 → CONFLICT", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockFindUserIdByEmail.mockResolvedValue("u7");
    mockAddOrganizationMember.mockRejectedValue(apiError(400, "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION"));

    await expect(
      callProc(organizations.memberAdd, { id: "o1", email: "a@x.test", role: "member" }, "admin"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("memberRemove / memberRole 透传操作者与 member 行 ID", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 2));

    await expect(callProc(organizations.memberRemove, { id: "o1", memberId: "m2" }, "admin")).resolves.toBeUndefined();
    expect(mockRemoveOrganizationMember).toHaveBeenCalledWith(
      { userId: "u1", headers: expect.any(Headers) },
      { organizationId: "o1", memberId: "m2" },
    );

    await expect(
      callProc(organizations.memberRole, { id: "o1", memberId: "m2", role: "admin" }, "admin"),
    ).resolves.toEqual({ id: "m2" });
    expect(mockUpdateOrganizationMemberRole).toHaveBeenCalledWith(
      { userId: "u1", headers: expect.any(Headers) },
      { organizationId: "o1", memberId: "m2", role: "admin" },
    );
  });

  it("memberRemove：官方「不能移除唯一 owner」→ CONFLICT；成员不存在 → NOT_FOUND", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null, 1));
    mockRemoveOrganizationMember.mockRejectedValueOnce(
      apiError(400, "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER"),
    );
    await expect(callProc(organizations.memberRemove, { id: "o1", memberId: "m2" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    mockRemoveOrganizationMember.mockRejectedValueOnce(apiError(400, "MEMBER_NOT_FOUND"));
    await expect(callProc(organizations.memberRemove, { id: "o1", memberId: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("memberRole：非 admin 角色被契约拒绝（BAD_REQUEST）", async () => {
    asAdmin();
    await expect(
      callProc(organizations.memberRole, { id: "o1", memberId: "m2", role: "superuser" }, "admin"),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mockUpdateOrganizationMemberRole).not.toHaveBeenCalled();
  });

  it("未登录 → 401（成员写端点同样经 authMiddleware）", async () => {
    await expect(callProc(organizations.memberRemove, { id: "o1", memberId: "m2" }, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});

describe("organizations.invitations / invite / invitationCancel（A-31 邀请重发）", () => {
  const invitation = {
    id: "inv-1",
    email: "new@x.test",
    role: "member",
    status: "pending",
    expiresAt: new Date(isoDate),
    createdAt: new Date(isoDate),
  };

  it("invitations 返回契约形状（Date → ISO）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockListOrganizationInvitations.mockResolvedValue([invitation]);

    await expect(callProc(organizations.invitations, { id: "o1" }, "admin")).resolves.toEqual([
      { ...invitation, expiresAt: isoDate, createdAt: isoDate },
    ]);
  });

  it("invitations：组织不存在 → 404", async () => {
    asAdmin();
    await expect(callProc(organizations.invitations, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("invite 默认 resend=false，重发时透传官方 resend 语义", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockInviteOrganizationMember.mockResolvedValue(invitation);

    await callProc(organizations.invite, { id: "o1", email: "new@x.test", role: "member" }, "admin");
    expect(mockInviteOrganizationMember).toHaveBeenCalledWith(
      { userId: "u1", headers: expect.any(Headers) },
      { organizationId: "o1", email: "new@x.test", role: "member", resend: false },
    );

    await callProc(organizations.invite, { id: "o1", email: "new@x.test", role: "member", resend: true }, "admin");
    const [, second] = mockInviteOrganizationMember.mock.calls[1] as [unknown, Record<string, unknown>];
    expect(second.resend).toBe(true);
  });

  it("invite：官方重复邀请错误 → CONFLICT；expiresAt 缺失归一 null", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    // 官方 1.7 真实错误码（crud-invites.mjs:134），旧用例的 INVITATION_ALREADY_EXISTS 不存在
    mockInviteOrganizationMember.mockRejectedValueOnce(apiError(400, "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION"));
    await expect(
      callProc(organizations.invite, { id: "o1", email: "new@x.test", role: "member" }, "admin"),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    mockInviteOrganizationMember.mockResolvedValueOnce({ ...invitation, expiresAt: null });
    const out = await callProc(organizations.invite, { id: "o1", email: "new@x.test", role: "member" }, "admin");
    expect(out.expiresAt).toBeNull();
  });

  it("invitationCancel 透传邀请 ID", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    await expect(
      callProc(organizations.invitationCancel, { id: "o1", invitationId: "inv-1" }, "admin"),
    ).resolves.toBeUndefined();
    expect(mockCancelOrganizationInvitation).toHaveBeenCalledWith(
      { userId: "u1", headers: expect.any(Headers) },
      { organizationId: "o1", invitationId: "inv-1" },
    );
  });

  it("invitationCancel：邀请不存在 → NOT_FOUND", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockCancelOrganizationInvitation.mockRejectedValue(apiError(400, "INVITATION_NOT_FOUND"));
    await expect(
      callProc(organizations.invitationCancel, { id: "o1", invitationId: "gone" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("organizations 写端点：组织不存在与官方错误归类补全", () => {
  /** 五个写/读端点在组织缺失时必须 404 且不触碰官方端点 */
  const missingCases: readonly {
    readonly name: string;
    readonly proc: unknown;
    readonly input: Record<string, unknown>;
    readonly dal: { mock: { calls: unknown[][] } };
  }[] = [
    {
      name: "memberAdd",
      proc: organizations.memberAdd,
      input: { id: "gone", email: "a@x.test", role: "member" },
      dal: mockAddOrganizationMember,
    },
    {
      name: "memberRemove",
      proc: organizations.memberRemove,
      input: { id: "gone", memberId: "m1" },
      dal: mockRemoveOrganizationMember,
    },
    {
      name: "memberRole",
      proc: organizations.memberRole,
      input: { id: "gone", memberId: "m1", role: "admin" },
      dal: mockUpdateOrganizationMemberRole,
    },
    {
      name: "invitations",
      proc: organizations.invitations,
      input: { id: "gone" },
      dal: mockListOrganizationInvitations,
    },
    {
      name: "invite",
      proc: organizations.invite,
      input: { id: "gone", email: "a@x.test", role: "member" },
      dal: mockInviteOrganizationMember,
    },
    {
      name: "invitationCancel",
      proc: organizations.invitationCancel,
      input: { id: "gone", invitationId: "i1" },
      dal: mockCancelOrganizationInvitation,
    },
  ];

  for (const item of missingCases) {
    it(`${item.name}：组织不存在 → NOT_FOUND 且不调用 DAL 写`, async () => {
      asAdmin();
      mockGetOrganizationById.mockResolvedValue(null);
      await expect(callProc(item.proc, item.input, "admin")).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      expect(item.dal).not.toHaveBeenCalled();
    });
  }

  it("memberRole：官方错误按错误码归类（ROLE_NOT_FOUND→NOT_FOUND；无码 400→BAD_REQUEST）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockUpdateOrganizationMemberRole.mockRejectedValue(apiError(400, "ROLE_NOT_FOUND"));
    await expect(
      callProc(organizations.memberRole, { id: "o1", memberId: "m1", role: "admin" }, "admin"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    mockUpdateOrganizationMemberRole.mockRejectedValue({ status: 400, message: "" });
    await expect(
      callProc(organizations.memberRole, { id: "o1", memberId: "m1", role: "admin" }, "admin"),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("organizations.create — 官方端点错误归类（A-02）", () => {
  it("官方 createOrganization 抛错 → 经 toOrgOrpcError 映射（不透传原始 500）", async () => {
    asAdmin();
    mockGetOrganizationById.mockResolvedValue(org("o1", "总部", null));
    mockCreateOrganization.mockRejectedValueOnce(new Error("official endpoint down"));

    // 未知错误无规则命中且无 401/403 → BAD_REQUEST（统一错误面，不透传原始 500）
    await expect(callProc(organizations.create, { name: "研发部", parentId: "o1" }, "admin")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
