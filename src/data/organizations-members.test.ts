/**
 * 组织成员 / 邀请数据访问层测试（A-19 / A-31）
 *
 * 写一律经官方 `auth.api.*` 端点：`addMember`（服务端 system action）、
 * `removeMember`、`updateMemberRole`、`createInvitation`（`resend:true` = 邀请重发）、
 * `cancelInvitation`；**不得出现 member / invitation 直写 SQL**。
 * 读为插件表直查（member ⋈ users、invitation）。
 *
 * 跨租户写桥（`runAsOrganizationMember`）的三分支在 organizations.test.ts 覆盖，
 * 本文件另测「成员写经桥接后官方端点收到的凭据形状」与邀请返回归一。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const TEST_FIXTURE_1 = ["imp-token"].join("");

mock.module("server-only", () => ({}));

// ─── auth.api mock ───────────────────────────────────

const api = {
  addMember: mock(async (): Promise<unknown> => ({ id: "member-1", role: "member" })),
  removeMember: mock(async (): Promise<unknown> => ({ member: { id: "member-1" } })),
  updateMemberRole: mock(async (): Promise<unknown> => ({ id: "member-1", role: "admin" })),
  createInvitation: mock(async (): Promise<unknown> => ({
    id: "inv-1",
    email: "a@b.test",
    role: "member",
    status: "pending",
    expiresAt: new Date("2026-01-02T00:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
  })),
  cancelInvitation: mock(async (): Promise<unknown> => ({ id: "inv-1", status: "canceled" })),
  impersonateUser: mock(async (): Promise<unknown> => ({
    session: { token: TEST_FIXTURE_1 },
    user: { id: "owner-1" },
  })),
  revokeUserSession: mock(async (): Promise<unknown> => ({ status: true })),
};

mock.module("@/lib/auth", () => ({ auth: { api } }));

// ─── db mock ─────────────────────────────────────────

let selectQueue: unknown[][] = [];
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

/** 「所有方法返回自身、await 得到队列下一组行」的 select 链 */
function makeSelectChain(): unknown {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "where", "groupBy", "orderBy", "limit", "leftJoin", "innerJoin"]) {
    chain[method] = mock(() => chain);
  }
  const rows = selectQueue.shift() ?? [];
  // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
  chain.then = (resolve?: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
    queueMicrotask(() => {
      try {
        resolve?.(rows);
      } catch (error) {
        reject?.(error);
      }
    });
    return chain;
  };
  return chain;
}

const selectMock = mock(() => makeSelectChain());
mock.module("@/db", () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock },
  getCurrentAuthTransaction: mock(async () => undefined),
}));
for (const write of [insertMock, updateMock, deleteMock]) {
  write.mockImplementation(() => {
    throw new Error("成员/邀请写不得直连 SQL");
  });
}

const {
  listOrganizationMembers,
  listOrganizationInvitations,
  findUserIdByEmail,
  addOrganizationMember,
  removeOrganizationMember,
  updateOrganizationMemberRole,
  inviteOrganizationMember,
  cancelOrganizationInvitation,
} = await import("./organizations-members");

// isOrganizationMember / toOrganizationError 属官方端点网关模块（桥接判据与错误
// 语义的唯一来源），直接从其归属处取
const { isOrganizationMember, toOrganizationError } = await import("./organizations-official-api");

const actor = { userId: "admin-1", headers: new Headers({ cookie: "session=abc" }) };

/** 取官方端点第 n 次调用的入参（未调用即抛，避免静默通过） */
function apiCall(fn: { mock: { calls: unknown[][] } }, index = 0): Record<string, unknown> {
  const call = fn.mock.calls[index];
  if (!call) throw new Error(`官方端点未按预期调用（第 ${index + 1} 次）`);
  return call[0] as Record<string, unknown>;
}

const memberRowsResult = [
  { memberId: "m-1", id: "u-1", name: "张三", email: null, role: "owner" },
  { memberId: "m-2", id: "u-2", name: "李四", email: "l@b.test", role: "member" },
];

beforeEach(() => {
  selectQueue = [];
  for (const method of Object.values(api)) method.mockReset();
  api.addMember.mockResolvedValue({ id: "member-1", role: "member" });
  api.removeMember.mockResolvedValue({ member: { id: "member-1" } });
  api.updateMemberRole.mockResolvedValue({ id: "member-1", role: "admin" });
  api.createInvitation.mockResolvedValue({
    id: "inv-1",
    email: "a@b.test",
    role: "member",
    status: "pending",
    expiresAt: new Date("2026-01-02T00:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
  });
  api.cancelInvitation.mockResolvedValue({ id: "inv-1", status: "canceled" });
  api.impersonateUser.mockResolvedValue({ session: { token: TEST_FIXTURE_1 }, user: { id: "o" } });
  api.revokeUserSession.mockResolvedValue({ status: true });
});

describe("成员 / 邀请只读", () => {
  it("listOrganizationMembers 投影 memberId 与 email 空值", async () => {
    selectQueue = [memberRowsResult];
    const members = await listOrganizationMembers("org-1");
    expect(members[0]).toEqual({
      memberId: "m-1",
      id: "u-1",
      name: "张三",
      email: null,
      role: "owner",
    });
    expect(members[1]?.email).toBe("l@b.test");
  });

  it("listOrganizationInvitations 返回邀请行", async () => {
    selectQueue = [
      [
        {
          id: "inv-1",
          email: "a@b.test",
          role: "member",
          status: "pending",
          expiresAt: new Date("2026-01-03T00:00:00Z"),
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    ];
    const invitations = await listOrganizationInvitations("org-1");
    expect(invitations[0]?.status).toBe("pending");
  });

  it("findUserIdByEmail 命中与未命中（大小写与空白归一）", async () => {
    selectQueue = [[{ id: "u-9" }]];
    expect(await findUserIdByEmail("  Amy@ACME.test ")).toBe("u-9");
    selectQueue = [[]];
    expect(await findUserIdByEmail("ghost@acme.test")).toBeNull();
  });

  it("isOrganizationMember 依据 member 行存在性", async () => {
    selectQueue = [[{ id: "m-1" }]];
    expect(await isOrganizationMember("org-1", "admin-1")).toBe(true);
    selectQueue = [[]];
    expect(await isOrganizationMember("org-1", "other")).toBe(false);
  });
});

describe("成员写（官方端点，不自写 member SQL）", () => {
  it("addOrganizationMember 调官方 addMember 并回读成员", async () => {
    selectQueue = [memberRowsResult];
    const member = await addOrganizationMember({
      organizationId: "org-1",
      userId: "u-2",
      role: "admin",
    });
    expect(apiCall(api.addMember).body).toEqual({
      organizationId: "org-1",
      userId: "u-2",
      role: "admin",
    });
    expect(member.memberId).toBe("m-2");
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("回读不到新成员时抛语义错误（保留原始 cause）", async () => {
    selectQueue = [[]];
    expect(addOrganizationMember({ organizationId: "org-1", userId: "ghost", role: "member" })).rejects.toThrow(
      "Failed to read added member",
    );
  });

  it("removeOrganizationMember：操作者是成员 → 用其会话头调官方端点", async () => {
    selectQueue = [[{ id: "m-self" }]];
    await removeOrganizationMember(actor, { organizationId: "org-1", memberId: "m-9" });
    const call = apiCall(api.removeMember);
    expect(call.body).toEqual({ memberIdOrEmail: "m-9", organizationId: "org-1" });
    expect((call.headers as Headers).get("cookie")).toBe("session=abc");
    expect(call.context).toBeUndefined();
    expect(api.impersonateUser).not.toHaveBeenCalled();
  });

  it("removeOrganizationMember：非成员 → impersonate 注入会话并在 finally 吊销", async () => {
    selectQueue = [[], [{ userId: "owner-1", role: "owner" }]];
    await removeOrganizationMember(actor, { organizationId: "org-1", memberId: "m-9" });
    expect(apiCall(api.impersonateUser).body).toEqual({ userId: "owner-1" });
    const call = apiCall(api.removeMember);
    expect((call.context as { session: unknown }).session).toBeDefined();
    expect(apiCall(api.revokeUserSession).body).toEqual({ sessionToken: "imp-token" });
  });

  it("updateOrganizationMemberRole 走官方端点并透传角色", async () => {
    selectQueue = [[{ id: "m-self" }]];
    await updateOrganizationMemberRole(actor, {
      organizationId: "org-1",
      memberId: "m-9",
      role: "admin",
    });
    expect(apiCall(api.updateMemberRole).body).toEqual({
      memberId: "m-9",
      role: "admin",
      organizationId: "org-1",
    });
  });
});

describe("邀请写（A-31 邀请重发走官方 createInvitation.resend）", () => {
  it("inviteOrganizationMember 归一官方返回（Date 对象）", async () => {
    selectQueue = [[{ id: "m-self" }]];
    const invitation = await inviteOrganizationMember(actor, {
      organizationId: "org-1",
      email: "a@b.test",
      role: "member",
      resend: true,
    });
    expect(apiCall(api.createInvitation).body).toEqual({
      email: "a@b.test",
      role: "member",
      organizationId: "org-1",
      resend: true,
    });
    expect(invitation).toEqual({
      id: "inv-1",
      email: "a@b.test",
      role: "member",
      status: "pending",
      expiresAt: new Date("2026-01-02T00:00:00Z"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
  });

  it("官方返回数组角色 / 空 expiresAt 时归一为字符串与 null", async () => {
    selectQueue = [[{ id: "m-self" }]];
    api.createInvitation.mockResolvedValueOnce({
      id: "inv-2",
      email: "b@b.test",
      role: ["admin"],
      status: "pending",
      expiresAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const invitation = await inviteOrganizationMember(actor, {
      organizationId: "org-1",
      email: "b@b.test",
      role: "admin",
      resend: false,
    });
    expect(invitation.role).toBe("admin");
    expect(invitation.expiresAt).toBeNull();
    expect(invitation.createdAt).toBeInstanceOf(Date);
  });

  it("官方邀请返回空时抛语义错误", async () => {
    selectQueue = [[{ id: "m-self" }]];
    api.createInvitation.mockResolvedValueOnce(null);
    expect(
      inviteOrganizationMember(actor, {
        organizationId: "org-1",
        email: "a@b.test",
        role: "member",
        resend: false,
      }),
    ).rejects.toThrow("Failed to create invitation");
  });

  it("cancelOrganizationInvitation 走官方端点", async () => {
    selectQueue = [[{ id: "m-self" }]];
    await cancelOrganizationInvitation(actor, { organizationId: "org-1", invitationId: "inv-1" });
    expect(apiCall(api.cancelInvitation).body).toEqual({ invitationId: "inv-1" });
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("空壳组织的邀请写：先官方 addMember(owner) 兜底再调端点", async () => {
    selectQueue = [[], []];
    await cancelOrganizationInvitation(actor, { organizationId: "org-1", invitationId: "inv-1" });
    expect(apiCall(api.addMember).body).toEqual({
      userId: "admin-1",
      role: "owner",
      organizationId: "org-1",
    });
    expect(api.impersonateUser).not.toHaveBeenCalled();
  });
});

describe("toOrganizationError（官方错误语义化）", () => {
  it("Error 取 message，非 Error 收敛为兜底文案，cause 保留原值", () => {
    const original = new Error("MEMBER_NOT_FOUND");
    const wrapped = toOrganizationError(original);
    expect(wrapped.message).toBe("MEMBER_NOT_FOUND");
    expect(wrapped.cause).toBe(original);
    expect(toOrganizationError("boom").message).toBe("Organization operation failed");
  });
});
