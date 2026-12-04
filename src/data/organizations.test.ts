import { and, eq } from "drizzle-orm";

/**
 * 组织数据访问层测试（organization 生命周期：读 / 官方端点写 / 桥接 / 会话清理）
 *
 * 口径（A-02 / A-19）：**写一律经官方 `auth.api.*` 端点，DAL 不再直写
 * organization 表**。因此核心断言是「官方方法被以正确 body 调用」+「insert/delete
 * 从不被调用」，而不是 SQL 形状。成员与邀请见 organizations-members.test.ts。
 *
 * - createOrganization：官方 system action（无 headers、body.userId=操作者）→
 *   插件自动写 owner member；可选 initialAdminUserId 追加一次 addMember(admin)
 * - updateOrganization / deleteOrganization：`runAsOrganizationMember` 三分支
 *   （成员直调 / impersonate→写→finally 吊销 / 空壳先 addMember(owner) 兜底）
 * - metadata 双态读取（A-56：官方 adapter 写 stringify，列为 text）
 *
 * @remarks db 以 mock.module("@/db") 隔离；auth 以 mock.module("@/lib/auth") 隔离
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { sessions } from "@/db/schema/users";

const TEST_FIXTURE_1 = ["imp-token"].join("");

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

// ─── auth.api mock（官方端点） ───────────────────────

const api = {
  createOrganization: mock(async (): Promise<unknown> => ({ id: "org-1", name: "n", slug: "s" })),
  updateOrganization: mock(async (): Promise<unknown> => ({ id: "org-1" })),
  deleteOrganization: mock(async (): Promise<unknown> => ({ id: "org-1" })),
  addMember: mock(async (): Promise<unknown> => ({ id: "member-1", role: "member" })),
  impersonateUser: mock(async (): Promise<unknown> => ({
    session: { token: TEST_FIXTURE_1, activeOrganizationId: "org-1" },
    user: { id: "owner-1" },
  })),
  revokeUserSession: mock(async (): Promise<unknown> => ({ status: true })),
};

mock.module("@/lib/auth", () => ({ auth: { api } }));

// ─── db mock ─────────────────────────────────────────

/** 每次 select 终端返回的行（按查询顺序消费） */
let selectQueue: unknown[][] = [];
/** update 链捕获 */
let updateSetPayload: Record<string, unknown> = {};
let updateWherePayload: unknown;
let updateReturningRows: unknown[] = [{ id: "s-1" }];

const insertMock = mock();
const deleteMock = mock();

/** 构造一条「所有方法返回自身、await 得到队列下一组行」的 select 链 */
function makeSelectChain(): unknown {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "where", "groupBy", "orderBy", "limit", "leftJoin", "innerJoin"]) {
    chain[method] = mock(() => chain);
  }
  const rows = selectQueue.shift() ?? [];
  // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
  chain.then = (resolve?: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
    // 微任务兑现（与真实查询「await 得到行数组」同形）；不用 wall-clock timer，
    // 也不用 promise 链，保持确定性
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
const updateMock = mock(() => {
  const setPayload = mock((payload: Record<string, unknown>) => {
    updateSetPayload = payload;
    return {
      where: (condition: unknown) => {
        updateWherePayload = condition;
        return {
          returning: async (): Promise<unknown[]> => updateReturningRows,
        };
      },
    };
  });
  return { set: setPayload };
});

mock.module("@/db", () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock },
  getCurrentAuthTransaction: mock(async () => undefined),
}));

insertMock.mockImplementation(() => {
  throw new Error("DAL 不应再直插 organization 表");
});
deleteMock.mockImplementation(() => {
  throw new Error("DAL 不应再直删 organization 表");
});

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const {
  listOrganizations,
  getOrganizationById,
  createOrganization,
  updateOrganization,
  deleteOrganization,
  clearActiveOrganizationSessions,
  clearActiveOrganizationForMember,
} = await import("./organizations");

const actor = { userId: "admin-1", headers: new Headers({ cookie: "session=abc" }) };

/** 取官方端点第 n 次调用的入参（未调用即抛，避免 optional chaining 静默通过） */
function apiCall(fn: { mock: { calls: unknown[][] } }, index = 0): Record<string, unknown> {
  const call = fn.mock.calls[index];
  if (!call) throw new Error(`官方端点未按预期调用（第 ${index + 1} 次）`);
  return call[0] as Record<string, unknown>;
}

/** 组织详情行（list/get 的聚合形状） */
function orgRow(memberCount: number, overrides: Record<string, unknown> = {}) {
  return [{ organization: pluginOrg(overrides), memberCount }];
}

/** 构造一条完整的插件组织行（metadata 支持 text / object 双态） */
function pluginOrg(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "org-1",
    name: "华东大区",
    slug: "华东大区",
    logo: null,
    metadata: { description: "区业务" },
    parentId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    ...overrides,
  };
}

beforeEach(() => {
  selectQueue = [];
  updateSetPayload = {};
  updateWherePayload = undefined;
  updateReturningRows = [{ id: "s-1" }];
  for (const method of Object.values(api)) method.mockReset();
  api.createOrganization.mockResolvedValue({ id: "org-1", name: "n", slug: "s" });
  api.updateOrganization.mockResolvedValue({ id: "org-1" });
  api.deleteOrganization.mockResolvedValue({ id: "org-1" });
  api.addMember.mockResolvedValue({ id: "member-1", role: "member" });
  api.impersonateUser.mockResolvedValue({
    session: { token: TEST_FIXTURE_1, activeOrganizationId: "org-1" },
    user: { id: "owner-1" },
  });
  api.revokeUserSession.mockResolvedValue({ status: true });
});

describe("组织只读查询", () => {
  it("listOrganizations 聚合成员数并投影 slug", async () => {
    selectQueue = [orgRow("3")];
    const orgs = await listOrganizations();
    expect(orgs).toHaveLength(1);
    expect(orgs[0]).toMatchObject({
      id: "org-1",
      slug: "华东大区",
      memberCount: 3,
      description: "区业务",
    });
  });

  it("getOrganizationById 命中与未命中", async () => {
    selectQueue = [orgRow(0)];
    expect(await getOrganizationById("org-1")).toMatchObject({ id: "org-1", memberCount: 0 });
    selectQueue = [[]];
    expect(await getOrganizationById("missing")).toBeNull();
  });

  it("metadata 为 JSON 文本（A-56 text 列）时仍能取 description", async () => {
    selectQueue = [orgRow(1, { metadata: '{"description":"文本态"}' })];
    expect((await getOrganizationById("org-1"))?.description).toBe("文本态");
  });

  it("metadata 损坏 / 非对象 / 数组时收敛为空描述", async () => {
    const cases: unknown[] = ["{坏 JSON", '["arr"]', "[1,2]", 42, undefined];
    for (const metadata of cases) {
      selectQueue = [orgRow(1, { metadata })];
      expect((await getOrganizationById("org-1"))?.description).toBeNull();
    }
  });

  it("clearActiveOrganizationSessions 返回被清理行数", async () => {
    updateReturningRows = [{ id: "s-1" }, { id: "s-2" }];
    expect(await clearActiveOrganizationSessions("org-1")).toBe(2);
    expect(updateSetPayload).toEqual({ activeOrganizationId: null });
  });

  it("clearActiveOrganizationForMember 仅清「该组织 + 该用户」的会话", async () => {
    updateReturningRows = [{ id: "s-1" }, { id: "s-2" }];
    expect(await clearActiveOrganizationForMember("org-1", "u-1")).toBe(2);
    expect(updateSetPayload).toEqual({ activeOrganizationId: null });
    // 两个过滤条件缺一不可：其它组织的 active org、同组织其它成员的会话都必须保留
    expect(updateWherePayload).toEqual(and(eq(sessions.activeOrganizationId, "org-1"), eq(sessions.userId, "u-1")));
  });
});

describe("createOrganization（A-02 官方 system action）", () => {
  it("以操作者为 owner 建组织：不发 headers、body 带 userId，成员数=1", async () => {
    selectQueue = [[], orgRow(1)];
    const org = await createOrganization(actor, {
      name: "华东大区",
      description: "区业务",
      parentId: undefined,
      initialAdminUserId: undefined,
    });

    const call = apiCall(api.createOrganization);
    expect(call.headers).toBeUndefined();
    expect(call.body).toEqual({
      name: "华东大区",
      slug: "华东大区",
      userId: "admin-1",
      metadata: { description: "区业务" },
    });
    // 成员行由官方插件写入，DAL 不再自插 organization/member
    expect(insertMock).not.toHaveBeenCalled();
    expect(org.memberCount).toBe(1);
  });

  it("带 parentId 与指定初始管理员：额外 addMember(admin)", async () => {
    selectQueue = [[], orgRow(2)];
    await createOrganization(actor, {
      name: "华南",
      description: undefined,
      parentId: "org-root",
      initialAdminUserId: "u-admin-2",
    });
    const call = apiCall(api.createOrganization);
    expect((call.body as Record<string, unknown>).parentId).toBe("org-root");
    expect("metadata" in (call.body as object)).toBe(false);
    expect(apiCall(api.addMember).body).toEqual({
      userId: "u-admin-2",
      role: "admin",
      organizationId: "org-1",
    });
  });

  it("指定初始管理员即操作者本人时不重复加成员", async () => {
    selectQueue = [[], orgRow(1)];
    await createOrganization(actor, {
      name: "S",
      description: undefined,
      parentId: undefined,
      initialAdminUserId: "admin-1",
    });
    expect(api.addMember).not.toHaveBeenCalled();
  });

  it("slug 冲突追加序号；纯符号名回退 org-<id>", async () => {
    // base 占用 → dup-2、dup-3 占用 → dup-4 空闲（队列顺序 = 查询顺序）
    selectQueue = [[{ slug: "dup" }], [{ id: "x" }], [{ id: "x" }], [], orgRow(1)];
    await createOrganization(actor, {
      name: "Dup",
      description: undefined,
      parentId: undefined,
      initialAdminUserId: undefined,
    });
    expect((apiCall(api.createOrganization).body as Record<string, string>).slug).toBe("dup-4");

    api.createOrganization.mockReset();
    api.createOrganization.mockResolvedValue({ id: "org-1", name: "n", slug: "s" });
    selectQueue = [[], orgRow(1, { slug: "org-admin-1" })];
    await createOrganization(actor, {
      name: "！！！",
      description: undefined,
      parentId: undefined,
      initialAdminUserId: undefined,
    });
    apiCall(api.createOrganization);
    expect((apiCall(api.createOrganization).body as Record<string, string>).slug).toBe("org-admin-1");
  });

  it("极端冲突（后缀全被占用）时以操作者 ID 收口", async () => {
    selectQueue = Array.from({ length: 999 }, () => [{ id: "x" }]).concat([orgRow(1)]);
    await createOrganization(actor, {
      name: "Dup",
      description: undefined,
      parentId: undefined,
      initialAdminUserId: undefined,
    });
    expect((apiCall(api.createOrganization).body as Record<string, string>).slug).toBe("dup-admin-1");
  });

  it("官方返回空 / 回读缺失时抛错", async () => {
    api.createOrganization.mockResolvedValueOnce(null);
    selectQueue = [[]];
    expect(
      createOrganization(actor, {
        name: "X",
        description: undefined,
        parentId: undefined,
        initialAdminUserId: undefined,
      }),
    ).rejects.toThrow("Failed to create organization");

    api.createOrganization.mockResolvedValueOnce({ id: "org-x", name: "x", slug: "x" });
    selectQueue = [[], []];
    expect(
      createOrganization(actor, {
        name: "X",
        description: undefined,
        parentId: undefined,
        initialAdminUserId: undefined,
      }),
    ).rejects.toThrow("Failed to read created organization");
  });
});

describe("runAsOrganizationMember 三分支（W0 裁决：官方端点 + 一次性 impersonation）", () => {
  it("操作者是成员：直接用其会话头调用，不 impersonate", async () => {
    selectQueue = [
      orgRow(2), // getOrganizationById
      [{ metadata: { description: "旧" } }], // metadata 合并读
      [{ id: "m-self" }], // isOrganizationMember
      orgRow(2), // 更新后回读
    ];
    await updateOrganization(actor, "org-1", {
      name: "改名",
      description: undefined,
      parentId: null,
    });
    const call = apiCall(api.updateOrganization);
    expect((call.headers as Headers).get("cookie")).toBe("session=abc");
    expect(call.context).toBeUndefined();
    expect(call.body).toEqual({
      organizationId: "org-1",
      data: { name: "改名", parentId: null, metadata: { description: "旧" } },
    });
    expect(api.impersonateUser).not.toHaveBeenCalled();
  });

  it("非成员：impersonate→以注入会话写→finally 立即吊销模拟会话", async () => {
    selectQueue = [
      orgRow(2),
      [{ metadata: { description: "旧" } }],
      [], // isOrganizationMember → false
      [{ userId: "owner-1", role: "owner" }], // findImpersonationTarget
      orgRow(2),
    ];
    await updateOrganization(actor, "org-1", {
      name: "改名",
      description: undefined,
      parentId: undefined,
    });
    expect(apiCall(api.impersonateUser).body).toEqual({ userId: "owner-1" });
    const call = apiCall(api.updateOrganization);
    expect((call.context as { session: { session: { token: string } } }).session.session.token).toBe("imp-token");
    expect(apiCall(api.revokeUserSession).body).toEqual({ sessionToken: "imp-token" });
  });

  it("官方写抛错时模拟会话仍被吊销（try/finally 必达）", async () => {
    selectQueue = [orgRow(2), [{ metadata: {} }], [], [{ userId: "owner-1", role: "owner" }]];
    api.updateOrganization.mockRejectedValueOnce(new Error("ORGANIZATION_NOT_FOUND"));
    expect(
      updateOrganization(actor, "org-1", {
        name: "改名",
        description: undefined,
        parentId: undefined,
      }),
    ).rejects.toThrow("ORGANIZATION_NOT_FOUND");
    expect(api.revokeUserSession).toHaveBeenCalledTimes(1);
  });

  it("空壳组织（无成员）：先官方 addMember(owner) 兜底，再用操作者会话", async () => {
    selectQueue = [orgRow(2), [{ metadata: {} }], [], [], orgRow(2)];
    await updateOrganization(actor, "org-1", {
      name: "改名",
      description: undefined,
      parentId: undefined,
    });
    expect(apiCall(api.addMember).body).toEqual({
      userId: "admin-1",
      role: "owner",
      organizationId: "org-1",
    });
    expect(api.impersonateUser).not.toHaveBeenCalled();
  });
});

describe("updateOrganization / deleteOrganization（A-19）", () => {
  it("组织不存在直接抛错，不触碰官方端点", async () => {
    selectQueue = [[]];
    expect(
      updateOrganization(actor, "ghost", {
        name: "n",
        description: undefined,
        parentId: undefined,
      }),
    ).rejects.toThrow("Organization not found");
    expect(api.updateOrganization).not.toHaveBeenCalled();
  });

  it("description 传空串删除 metadata.description 键", async () => {
    selectQueue = [orgRow(1), [{ metadata: { description: "旧", keep: 1 } }], [{ id: "m-self" }], orgRow(1)];
    await updateOrganization(actor, "org-1", {
      name: undefined,
      description: "",
      parentId: undefined,
    });
    const data = (apiCall(api.updateOrganization).body as { data: Record<string, unknown> }).data;
    expect(data.metadata).toEqual({ keep: 1 });
    expect("name" in data).toBe(false);
  });

  it("更新后回读为空时抛错", async () => {
    selectQueue = [orgRow(1), [{ metadata: {} }], [{ id: "m-self" }], []];
    expect(
      updateOrganization(actor, "org-1", {
        name: "n",
        description: undefined,
        parentId: undefined,
      }),
    ).rejects.toThrow("Organization not found");
  });

  it("deleteOrganization 走官方并清理会话 active org（不自删表行）", async () => {
    selectQueue = [[{ id: "m-self" }]];
    await deleteOrganization(actor, "org-1");
    const call = apiCall(api.deleteOrganization);
    expect(call.body).toEqual({ organizationId: "org-1" });
    expect((call.headers as Headers).get("cookie")).toBe("session=abc");
    expect(deleteMock).not.toHaveBeenCalled();
    expect(updateSetPayload).toEqual({ activeOrganizationId: null });
  });
});
