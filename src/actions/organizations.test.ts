/**
 * 管理员组织管理 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：actions 全部经 serverClient（真中间件链：authMiddleware →
 * auditWriteMiddleware → requirePermission → procedure handler）执行，
 * 业务逻辑单源于 src/server/procedures/organizations.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约校验错误映射（BAD_REQUEST）
 * - 入参形状映射（UI 旧入参 (id, input) → 契约 { id, ...input }）
 * - 组合壳数据拼装（adminListOrganizations：契约 tree → 页面扁平整树形状）
 * - 保护语义透传（子组织存在 CONFLICT、组织/用户不存在 NOT_FOUND；成员不再
 *   阻塞删除——官方 deleteOrganization 级联清理 member/invitation）
 * - 管理端组织详情（A-19/A-31）：成员列表/添加/移除/改角色、邀请列表/重发/撤销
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
// procedures 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

const mockListOrganizations = mock(async () => []);
const mockGetOrganizationById = mock(async () => null);
const mockCreateOrganization = mock(async () => ({}));
const mockUpdateOrganization = mock(async () => ({}));
const mockDeleteOrganization = mock(async () => {});
const mockListOrganizationMembers = mock(async () => []);
const mockListOrganizationInvitations = mock(async () => []);
const mockFindUserIdByEmail = mock(async (): string | null => null);
const mockAddOrganizationMember = mock(async () => ({}));
const mockRemoveOrganizationMember = mock(async () => {});
const mockUpdateOrganizationMemberRole = mock(async () => {});
const mockInviteOrganizationMember = mock(async () => ({}));
const mockCancelOrganizationInvitation = mock(async () => {});
mock.module("@/data/organizations", () => ({
  listOrganizations: mockListOrganizations,
  getOrganizationById: mockGetOrganizationById,
  createOrganization: mockCreateOrganization,
  updateOrganization: mockUpdateOrganization,
  deleteOrganization: mockDeleteOrganization,
}));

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

mock.module("@/data/users", () => ({
  getUserAuthStatus: mock(async () => ({ banned: false, role: "admin" })),
}));

// requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）——默认返回有效 admin 档案
mock.module("@/data/profile", () => ({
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

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const {
  adminListOrganizations,
  adminCreateOrganization,
  adminUpdateOrganization,
  adminDeleteOrganization,
  adminListOrganizationMembers,
  adminAddOrganizationMember,
  adminRemoveOrganizationMember,
  adminUpdateOrganizationMemberRole,
  adminListOrganizationInvitations,
  adminInviteOrganizationMember,
  adminCancelOrganizationInvitation,
} = await import("./organizations");

const isoDate = "2026-01-01T00:00:00.000Z";

/** DAL 返回形状的组织行（Date 时间） */
const sampleOrgRow = {
  id: "org-1",
  name: "研发部",
  slug: "yan-fa-bu",
  description: null,
  parentId: null,
  memberCount: 3,
  createdAt: new Date(isoDate),
  updatedAt: new Date(isoDate),
};

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockListOrganizations.mockReset();
  mockGetOrganizationById.mockReset();
  mockCreateOrganization.mockReset();
  mockUpdateOrganization.mockReset();
  mockDeleteOrganization.mockReset();
  mockListOrganizationMembers.mockReset();
  mockListOrganizationInvitations.mockReset();
  mockFindUserIdByEmail.mockReset();
  mockFindUserIdByEmail.mockResolvedValue(null);
  mockAddOrganizationMember.mockReset();
  mockAddOrganizationMember.mockResolvedValue({
    memberId: "m-1",
    id: "user-1",
    name: "Carol",
    email: "carol@example.com",
    role: "member",
  });
  mockRemoveOrganizationMember.mockReset();
  mockUpdateOrganizationMemberRole.mockReset();
  mockInviteOrganizationMember.mockReset();
  mockInviteOrganizationMember.mockResolvedValue({
    id: "inv-1",
    email: "new@example.com",
    role: "member",
    status: "pending",
    expiresAt: new Date(isoDate),
    createdAt: new Date(isoDate),
  });
  mockCancelOrganizationInvitation.mockReset();
  mockListOrganizationMembers.mockResolvedValue([]);
  mockListOrganizationInvitations.mockResolvedValue([]);
  mockInsertOperationLog.mockReset();

  // 默认：管理员已登录且拥有全部权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockListOrganizations.mockResolvedValue([]);
  mockGetOrganizationById.mockResolvedValue(null);
});

describe("organizations Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminListOrganizations → serverClient.organizations.tree（组合壳）", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminListOrganizations();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockListOrganizations).not.toHaveBeenCalled();
    });

    it("无权限（organizations.view）返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminListOrganizations();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockListOrganizations).not.toHaveBeenCalled();
    });

    it("契约 tree 输出（嵌套树、ISO 时间）展平为页面消费的扁平整树形状", async () => {
      mockListOrganizations.mockResolvedValue([
        sampleOrgRow,
        { ...sampleOrgRow, id: "org-2", name: "前端组", parentId: "org-1" },
      ]);

      const result = await adminListOrganizations();

      expect(result.ok).toBe(true);
      // 页面 buildOrgTree 消费扁平 OrgItem[]（键名：id/name/description/parentId/memberCount/createdAt）
      expect(result.data).toEqual([
        {
          id: "org-1",
          name: "研发部",
          description: null,
          parentId: null,
          memberCount: 3,
          createdAt: isoDate,
        },
        {
          id: "org-2",
          name: "前端组",
          description: null,
          parentId: "org-1",
          memberCount: 3,
          createdAt: isoDate,
        },
      ]);
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockListOrganizations.mockRejectedValue(new Error("db down"));

      const result = await adminListOrganizations();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
      expect(result.error?.message).toBe("查询失败");
    });
  });

  describe("adminCreateOrganization → serverClient.organizations.create（薄壳）", () => {
    it("合法入参透传契约 create 并返回组织详情", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);
      mockCreateOrganization.mockResolvedValue({ ...sampleOrgRow, id: "org-9", name: "市场部" });

      const result = await adminCreateOrganization({ name: "市场部", parentId: "org-1" });

      expect(result.ok).toBe(true);
      // DAL 新签名：(actor, input)——actor 为操作者凭据，input 为契约字段
      const [actor, input] = mockCreateOrganization.mock.calls[0] as [{ userId: string }, Record<string, unknown>];
      expect(actor.userId).toBe("admin-1");
      expect(input).toEqual({
        name: "市场部",
        description: undefined,
        parentId: "org-1",
        initialAdminUserId: undefined,
      });
      expect((result.data as { id: string }).id).toBe("org-9");
      expect((result.data as { createdAt: string }).createdAt).toBe(isoDate);
    });

    it("非法入参（空名称）返回 BAD_REQUEST（契约校验接管）", async () => {
      const result = await adminCreateOrganization({ name: "" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockCreateOrganization).not.toHaveBeenCalled();
    });

    it("父组织不存在时透传 NOT_FOUND", async () => {
      mockGetOrganizationById.mockResolvedValue(null);

      const result = await adminCreateOrganization({ name: "孤儿部", parentId: "ghost" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });
  });

  describe("adminUpdateOrganization → serverClient.organizations.update（薄壳：形状映射）", () => {
    it("UI 旧入参 (id, input) 映射为契约 { id, ...input }", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);
      mockUpdateOrganization.mockResolvedValue({ ...sampleOrgRow, name: "研发中心" });

      const result = await adminUpdateOrganization("org-1", { name: "研发中心" });

      expect(result.ok).toBe(true);
      const [actor, id, input] = mockUpdateOrganization.mock.calls[0] as [
        { userId: string },
        string,
        Record<string, unknown>,
      ];
      expect(actor.userId).toBe("admin-1");
      expect(id).toBe("org-1");
      expect(input).toEqual({
        name: "研发中心",
        description: undefined,
        parentId: undefined,
      });
      expect((result.data as { name: string }).name).toBe("研发中心");
    });

    it("parentId 透传（null = 提升为根，字符串 = 移动到新上级）", async () => {
      mockGetOrganizationById.mockResolvedValue({ ...sampleOrgRow, parentId: "org-9" });
      mockUpdateOrganization.mockResolvedValue({ ...sampleOrgRow, parentId: null });

      const result = await adminUpdateOrganization("org-1", { parentId: null });

      expect(result.ok).toBe(true);
      const [, , input] = mockUpdateOrganization.mock.calls[0] as [unknown, string, Record<string, unknown>];
      expect(input).toEqual({ name: undefined, description: undefined, parentId: null });
    });

    it("组织不存在时透传 NOT_FOUND", async () => {
      mockGetOrganizationById.mockResolvedValue(null);

      const result = await adminUpdateOrganization("ghost", { name: "新名" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockUpdateOrganization).not.toHaveBeenCalled();
    });
  });

  describe("adminDeleteOrganization → serverClient.organizations.delete（薄壳）", () => {
    it("合法删除透传契约 delete 并返回 { id }", async () => {
      mockGetOrganizationById.mockResolvedValue({ ...sampleOrgRow, memberCount: 0 });
      mockListOrganizations.mockResolvedValue([{ ...sampleOrgRow, memberCount: 0 }]);

      const result = await adminDeleteOrganization("org-1");

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ id: "org-1" });
      expect(mockDeleteOrganization).toHaveBeenCalledWith({ userId: "admin-1", headers: expect.any(Headers) }, "org-1");
    });

    it("存在非所有者成员（memberCount>1）→ CONFLICT", async () => {
      mockGetOrganizationById.mockResolvedValue({ ...sampleOrgRow, memberCount: 4 });
      mockListOrganizations.mockResolvedValue([{ ...sampleOrgRow, memberCount: 4 }]);

      const result = await adminDeleteOrganization("org-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(mockDeleteOrganization).not.toHaveBeenCalled();
    });

    it("仅所有者成员（memberCount=1）→ 允许删除", async () => {
      mockGetOrganizationById.mockResolvedValue({ ...sampleOrgRow, memberCount: 1 });
      mockListOrganizations.mockResolvedValue([{ ...sampleOrgRow, memberCount: 1 }]);

      const result = await adminDeleteOrganization("org-1");

      expect(result.ok).toBe(true);
      expect(mockDeleteOrganization).toHaveBeenCalled();
    });

    it("存在子组织时透传 CONFLICT", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);
      mockListOrganizations.mockResolvedValue([sampleOrgRow, { ...sampleOrgRow, id: "org-2", parentId: "org-1" }]);

      const result = await adminDeleteOrganization("org-1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(mockDeleteOrganization).not.toHaveBeenCalled();
    });

    it("组织不存在时透传 NOT_FOUND", async () => {
      mockGetOrganizationById.mockResolvedValue(null);

      const result = await adminDeleteOrganization("ghost");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });
  });

  describe("组织详情：成员与邀请薄壳（A-19/A-31）", () => {
    it("adminListOrganizationMembers / invitations 透传契约只读端点", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);
      mockListOrganizationMembers.mockResolvedValue([
        { memberId: "m-1", id: "user-1", name: "Carol", email: null, role: "owner" },
      ]);
      mockListOrganizationInvitations.mockResolvedValue([
        {
          id: "inv-1",
          email: "new@example.com",
          role: "member",
          status: "pending",
          expiresAt: new Date(isoDate),
          createdAt: new Date(isoDate),
        },
      ]);

      await expect(adminListOrganizationMembers("org-1")).resolves.toMatchObject({
        ok: true,
        data: [{ memberId: "m-1", id: "user-1", email: null }],
      });
      await expect(adminListOrganizationInvitations("org-1")).resolves.toMatchObject({
        ok: true,
        data: [{ id: "inv-1", status: "pending" }],
      });
      expect(mockListOrganizationMembers).toHaveBeenCalledWith("org-1");
    });

    it("adminAddOrganizationMember：邮箱经 procedure 解析为 userId 后走官方 addMember", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);
      mockFindUserIdByEmail.mockResolvedValue("user-1");

      const result = await adminAddOrganizationMember({
        id: "org-1",
        email: "carol@example.com",
        role: "member",
      });

      expect(result.ok).toBe(true);
      expect(mockAddOrganizationMember).toHaveBeenCalledWith({
        organizationId: "org-1",
        userId: "user-1",
        role: "member",
      });
    });

    it("adminAddOrganizationMember：邮箱未注册透传 NOT_FOUND", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);
      mockFindUserIdByEmail.mockResolvedValue(null);

      const result = await adminAddOrganizationMember({
        id: "org-1",
        email: "ghost@example.com",
        role: "member",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockAddOrganizationMember).not.toHaveBeenCalled();
    });

    it("adminRemoveOrganizationMember / adminUpdateOrganizationMemberRole 透传 member 行 ID", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);

      await expect(adminRemoveOrganizationMember({ id: "org-1", memberId: "m-1" })).resolves.toMatchObject({
        ok: true,
        data: { id: "m-1" },
      });
      expect(mockRemoveOrganizationMember).toHaveBeenCalledWith(
        { userId: "admin-1", headers: expect.any(Headers) },
        { organizationId: "org-1", memberId: "m-1" },
      );

      await expect(
        adminUpdateOrganizationMemberRole({ id: "org-1", memberId: "m-1", role: "admin" }),
      ).resolves.toMatchObject({ ok: true, data: { id: "m-1" } });
      expect(mockUpdateOrganizationMemberRole).toHaveBeenCalledWith(
        { userId: "admin-1", headers: expect.any(Headers) },
        { organizationId: "org-1", memberId: "m-1", role: "admin" },
      );
    });

    it("adminInviteOrganizationMember：resend 透传官方重发语义", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);

      const result = await adminInviteOrganizationMember({
        id: "org-1",
        email: "new@example.com",
        role: "member",
        resend: true,
      });

      expect(result.ok).toBe(true);
      expect(mockInviteOrganizationMember).toHaveBeenCalledWith(
        { userId: "admin-1", headers: expect.any(Headers) },
        { organizationId: "org-1", email: "new@example.com", role: "member", resend: true },
      );
    });

    it("adminCancelOrganizationInvitation 透传邀请 ID", async () => {
      mockGetOrganizationById.mockResolvedValue(sampleOrgRow);

      await expect(adminCancelOrganizationInvitation({ id: "org-1", invitationId: "inv-1" })).resolves.toMatchObject({
        ok: true,
        data: { id: "inv-1" },
      });
      expect(mockCancelOrganizationInvitation).toHaveBeenCalledWith(
        { userId: "admin-1", headers: expect.any(Headers) },
        { organizationId: "org-1", invitationId: "inv-1" },
      );
    });

    it("非 admin 角色 → FORBIDDEN（薄壳不改权限语义）", async () => {
      mockHasPermission.mockResolvedValue(false);

      const result = await adminAddOrganizationMember({
        id: "org-1",
        email: "carol@example.com",
        role: "member",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
    });
  });
});

describe("organizations 薄壳错误路径（每个写/读壳的 ORPCError→ActionResult 映射）", () => {
  /** 非法入参 → 契约校验 BAD_REQUEST，覆盖各壳的 catch 分支 */
  const invalidCases: readonly {
    readonly name: string;
    readonly run: () => Promise<{ ok: boolean; error?: { code?: string } }>;
  }[] = [
    { name: "members 列表", run: () => adminListOrganizationMembers("") },
    { name: "invitations 列表", run: () => adminListOrganizationInvitations("") },
    {
      name: "添加成员",
      run: () => adminAddOrganizationMember({ id: "org-1", email: "not-an-email", role: "member" }),
    },
    {
      name: "移除成员",
      run: () => adminRemoveOrganizationMember({ id: "org-1", memberId: "" }),
    },
    {
      name: "改角色",
      run: () => adminUpdateOrganizationMemberRole({ id: "org-1", memberId: "", role: "member" }),
    },
    {
      name: "邀请",
      run: () => adminInviteOrganizationMember({ id: "org-1", email: "nope", role: "member" }),
    },
    {
      name: "撤销邀请",
      run: () => adminCancelOrganizationInvitation({ id: "org-1", invitationId: "" }),
    },
  ];

  for (const item of invalidCases) {
    it(`${item.name}：非法入参归一为 BAD_REQUEST`, async () => {
      const result = await item.run();
      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
    });
  }

  it("权限不足：只读壳同样透传 FORBIDDEN", async () => {
    mockHasPermission.mockResolvedValue(false);
    await expect(adminListOrganizationMembers("org-1")).resolves.toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    await expect(adminListOrganizationInvitations("org-1")).resolves.toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });
});
