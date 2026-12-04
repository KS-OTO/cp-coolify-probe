/**
 * 组织官方端点网关测试（organizations-official-api.ts）
 *
 * 覆盖三件事（A-02 / A-19 / W0 裁决）：
 * 1. `toOrganizationError`：官方错误 → 语义化错误（message 取原始、cause 保留原值）
 * 2. `isOrganizationMember` / `findImpersonationTarget`：桥接判据的只读查询
 * 3. `runAsOrganizationMember` 三分支：成员直调（仅 headers）/ 非成员
 *    （官方 impersonateUser → `context.session` 注入 → **finally 必达** revokeUserSession）/
 *    空壳组织（先官方 addMember(owner) 兜底，再仅 headers）
 *
 * @remarks db 与 auth 全部 mock：断言的是「以什么凭据调官方端点」，不发真实请求
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const TEST_FIXTURE_1 = ["imp-token"].join("");

mock.module("server-only", () => ({}));

// ─── auth.api mock ───────────────────────────────────

const api = {
  addMember: mock(async (): Promise<unknown> => ({ id: "member-1" })),
  impersonateUser: mock(async (): Promise<unknown> => ({
    session: { token: TEST_FIXTURE_1 },
    user: { id: "owner-1" },
  })),
  revokeUserSession: mock(async (): Promise<unknown> => ({ status: true })),
};

mock.module("@/lib/auth", () => ({ auth: { api } }));

// ─── db mock（select 链：所有方法返回自身，await 得到队列下一组行） ───

let selectQueue: unknown[][] = [];

function makeSelectChain(): unknown {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "where", "orderBy", "limit"]) {
    chain[method] = mock(() => chain);
  }
  const rows = selectQueue.shift() ?? [];
  // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
  chain.then = (resolve?: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
    // 微任务兑现（与真实查询「await 得到行数组」同形）；不用 wall-clock timer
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
  db: {
    select: selectMock,
    insert: mock(() => {
      throw new Error("member 写不得直连 SQL");
    }),
    update: mock(() => {
      throw new Error("member 写不得直连 SQL");
    }),
    delete: mock(() => {
      throw new Error("member 写不得直连 SQL");
    }),
  },
  getCurrentAuthTransaction: mock(async () => undefined),
}));

const { toOrganizationError, isOrganizationMember, findImpersonationTarget, runAsOrganizationMember } =
  await import("./organizations-official-api");

const actor = { userId: "admin-1", headers: new Headers({ cookie: "session=abc" }) };

/** 桥接调用的凭据记录 */
type Seen = { headers: Headers; context?: { session: unknown } };

beforeEach(() => {
  selectQueue = [];
  for (const method of Object.values(api)) method.mockReset();
  api.addMember.mockResolvedValue({ id: "member-1" });
  api.impersonateUser.mockResolvedValue({
    session: { token: TEST_FIXTURE_1 },
    user: { id: "owner-1" },
  });
  api.revokeUserSession.mockResolvedValue({ status: true });
});

describe("toOrganizationError", () => {
  it("Error 取原始 message 并保留 cause", () => {
    const original = new Error("MEMBER_NOT_FOUND");
    const wrapped = toOrganizationError(original);
    expect(wrapped.message).toBe("MEMBER_NOT_FOUND");
    expect(wrapped.cause).toBe(original);
  });

  it("非 Error（字符串等）收敛为兜底文案", () => {
    expect(toOrganizationError("boom").message).toBe("Organization operation failed");
  });
});

describe("桥接判据只读查询", () => {
  it("isOrganizationMember 依据 member 行存在性", async () => {
    selectQueue = [[{ id: "m-1" }], []];
    expect(await isOrganizationMember("org-1", "admin-1")).toBe(true);
    expect(await isOrganizationMember("org-1", "other")).toBe(false);
  });

  it("findImpersonationTarget 优先级 owner → admin → 最早成员 → null", async () => {
    selectQueue = [
      [
        { userId: "u-admin", role: "admin" },
        { userId: "u-owner", role: "owner" },
      ],
    ];
    expect(await findImpersonationTarget("org-1")).toEqual({ userId: "u-owner", role: "owner" });

    // 多角色成员（官方 role 可为逗号串）也按 owner 优先
    selectQueue = [
      [
        { userId: "u-m", role: "member" },
        { userId: "u-a", role: "admin,member" },
      ],
    ];
    expect(await findImpersonationTarget("org-1")).toEqual({ userId: "u-a", role: "admin,member" });

    selectQueue = [[{ userId: "u-m", role: "member" }]];
    expect(await findImpersonationTarget("org-1")).toEqual({ userId: "u-m", role: "member" });

    selectQueue = [[]];
    expect(await findImpersonationTarget("org-1")).toBeNull();
  });
});

describe("runAsOrganizationMember 三分支", () => {
  it("操作者是成员：仅用其会话头调官方端点，不 impersonate、不注入会话", async () => {
    selectQueue = [[{ id: "m-self" }]];
    const seen: Seen[] = [];
    const out = await runAsOrganizationMember(actor, "org-1", async (credentials) => {
      seen.push(credentials);
      return "ok";
    });

    expect(out).toBe("ok");
    expect(seen[0]?.headers.get("cookie")).toBe("session=abc");
    expect(seen[0]?.context).toBeUndefined();
    expect(api.impersonateUser).not.toHaveBeenCalled();
    expect(api.addMember).not.toHaveBeenCalled();
  });

  it("非成员：impersonate → context.session 注入 → finally 吊销模拟会话", async () => {
    selectQueue = [[], [{ userId: "owner-1", role: "owner" }]];
    const seen: Seen[] = [];
    await runAsOrganizationMember(actor, "org-1", async (credentials) => {
      seen.push(credentials);
      return "written";
    });

    expect(api.impersonateUser).toHaveBeenCalledWith({
      body: { userId: "owner-1" },
      headers: actor.headers,
    });
    const injected = seen[0];
    if (!injected?.context) throw new Error("桥接未注入模拟会话");
    const session = injected.context.session as { session: { token: string } };
    expect(session.session.token).toBe("imp-token");
    expect(api.revokeUserSession).toHaveBeenCalledWith({
      body: { sessionToken: "imp-token" },
      headers: actor.headers,
    });
  });

  it("官方写抛错时模拟会话仍被吊销（try/finally 必达，异常原样上抛）", async () => {
    selectQueue = [[], [{ userId: "owner-1", role: "owner" }]];
    await expect(
      runAsOrganizationMember(actor, "org-1", async () => {
        throw new Error("ORGANIZATION_NOT_FOUND");
      }),
    ).rejects.toThrow("ORGANIZATION_NOT_FOUND");
    expect(api.revokeUserSession).toHaveBeenCalledTimes(1);
  });

  it("空壳组织（无任何成员）：先官方 addMember(owner) 兜底，再以操作者会话调用", async () => {
    selectQueue = [[], []];
    const seen: Seen[] = [];
    await runAsOrganizationMember(actor, "org-1", async (credentials) => {
      seen.push(credentials);
      return null;
    });

    expect(api.addMember).toHaveBeenCalledWith({
      body: { userId: "admin-1", role: "owner", organizationId: "org-1" },
    });
    expect(seen[0]?.context).toBeUndefined();
    expect(api.impersonateUser).not.toHaveBeenCalled();
  });

  it("模拟会话创建失败时异常上抛且不吊销（无 token 可吊销）", async () => {
    selectQueue = [[], [{ userId: "owner-1", role: "owner" }]];
    api.impersonateUser.mockRejectedValueOnce(new Error("ENDPOINT_DISABLED"));
    await expect(runAsOrganizationMember(actor, "org-1", async () => "never")).rejects.toThrow("ENDPOINT_DISABLED");
    expect(api.revokeUserSession).not.toHaveBeenCalled();
  });
});
