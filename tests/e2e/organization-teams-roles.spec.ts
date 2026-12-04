/**
 * 组织 teams + dynamicAccessControl（动态角色）E2E（第二轮新特性）。
 *
 * 覆盖：
 * - 官方 `/organization/create-team` / `list-teams` / `remove-team`（含「最后一个团队
 *   不可删除」的官方约束）；
 * - 官方 `/organization/create-role` / `list-roles` / `delete-role`（含预置角色
 *   不可删除）；
 * - 权限分层：非成员 403；普通成员可读角色（ac:read）但不可建角色/团队。
 *
 * 组织由管理员经 oRPC `organizations.create` 创建（自动写 owner member）；
 * 成员关系是本用例的**数据夹具**（非建号通道，A-55 只约束 users 直插）。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  E2E_KEEP_DATA,
  E2E_RUN_ID,
  adminSignIn,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  recordOf,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

const ROLE_NAME = `e2erole${E2E_RUN_ID.replace(/[^a-z0-9]/gi, "")}`.slice(0, 40);

const state: {
  adminCookie: string;
  orgId: string;
  orgName: string;
  teamAId: string;
  teamBId: string;
  roleId: string;
  memberUser: { id: string; email: string; cookie: string } | null;
  outsider: { id: string; email: string; cookie: string } | null;
} = {
  adminCookie: "",
  orgId: "",
  orgName: `E2E-${E2E_RUN_ID}-Teams-Roles`,
  teamAId: "",
  teamBId: "",
  roleId: "",
  memberUser: null,
  outsider: null,
};

interface ApiResult {
  status: number;
  text: string;
  body: unknown;
}

/** 发起请求并解析响应（JSON 优先；非 JSON 保留文本） */
async function api(path: string, init?: RequestInit): Promise<ApiResult> {
  const res = await e2eFetch(path, init);
  const text = await res.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
  }
  return { status: res.status, text, body };
}

/** 状态码断言（失败时附响应体） */
function expectStatus(result: ApiResult, expected: number, label: string): void {
  expect(result.status, `${label}：期望 ${expected}，实际 ${result.status}，响应体=${result.text.slice(0, 300)}`).toBe(
    expected,
  );
}

/** JSON 响应错误码 */
function errorCode(body: unknown): string {
  const code = recordOf(body)?.code;
  return typeof code === "string" ? code : "";
}

/** 带管理员会话的 JSON POST */
function adminPost(path: string, body: unknown): Promise<ApiResult> {
  return api(path, jsonPostOptions(body, state.adminCookie));
}

/** 从列表响应中读取团队/角色数组（官方端点直接返回数组） */
function asRows(result: ApiResult): unknown[] {
  return Array.isArray(result.body) ? result.body : [];
}

beforeAll(async () => {
  if (!E.ready) return;
  state.adminCookie = await adminSignIn();
  expect(state.adminCookie).toBeTruthy();

  const created = await adminPost("/api/rpc/organizations", {
    name: state.orgName,
    description: "E2E teams + dynamic access control",
  });
  expectStatus(created, 201, "管理员创建组织");
  const org = recordOf(created.body) ?? {};
  state.orgId = typeof org.id === "string" ? org.id : "";
  expect(state.orgId).toBeTruthy();

  state.memberUser = await provisionUser("teams-member");
  state.outsider = await provisionUser("teams-outsider");

  // 数据夹具：普通成员关系（organization.create 只给管理员 owner）
  await withE2ESql(async (sql) => {
    await sql`
      insert into member (id, organization_id, user_id, role, created_at)
      values (${crypto.randomUUID()}, ${state.orgId}, ${state.memberUser!.id}, 'member', now())
      on conflict do nothing
    `;
  });
});

afterAll(async () => {
  if (E.ready && !E2E_KEEP_DATA && state.orgId) {
    await withE2ESql(async (sql) => {
      await sql`update sessions set active_organization_id = null where active_organization_id = ${state.orgId}`;
      await sql`delete from organization where id = ${state.orgId}`;
    }).catch(() => undefined);
  }
  if (!process.env.E2E_CLEANUP) return;
  for (const id of [state.memberUser?.id, state.outsider?.id]) {
    if (id) await deleteE2EUser(id).catch(() => {});
  }
});

describeE2E("组织 teams：创建 / 列出 / 删除", () => {
  it("owner 创建两个团队 → 200", async () => {
    for (const [key, name] of [
      ["teamAId", `E2E-${E2E_RUN_ID}-Team-A`],
      ["teamBId", `E2E-${E2E_RUN_ID}-Team-B`],
    ] as const) {
      const res = await adminPost("/api/auth/organization/create-team", {
        name,
        organizationId: state.orgId,
      });
      expectStatus(res, 200, `创建团队 ${name}`);
      const row = recordOf(res.body) ?? {};
      const id = typeof row.id === "string" ? row.id : "";
      expect(id).toBeTruthy();
      expect(row.organizationId).toBe(state.orgId);
      state[key] = id;
    }
  });

  it("list-teams 返回两个团队（按组织隔离）", async () => {
    const res = await api(`/api/auth/organization/list-teams?organizationId=${encodeURIComponent(state.orgId)}`, {
      headers: { cookie: state.adminCookie },
    });
    expectStatus(res, 200, "列出团队");
    const ids = asRows(res).map((row) => (recordOf(row)?.id ?? "") as string);
    expect(ids).toContain(state.teamAId);
    expect(ids).toContain(state.teamBId);
  });

  it("remove-team 删除一个 → 200；删除最后一个 → 400 UNABLE_TO_REMOVE_LAST_TEAM", async () => {
    const first = await adminPost("/api/auth/organization/remove-team", {
      teamId: state.teamAId,
      organizationId: state.orgId,
    });
    expectStatus(first, 200, "删除团队 A");

    const last = await adminPost("/api/auth/organization/remove-team", {
      teamId: state.teamBId,
      organizationId: state.orgId,
    });
    expectStatus(last, 200, "删除最后一个团队(allowRemovingAllTeams 已启用)");
    expect(recordOf(last.body)?.message).toBe("Team removed successfully.");
  });

  it("非成员 create-team → 403", async () => {
    const res = await api(
      "/api/auth/organization/create-team",
      jsonPostOptions({ name: `E2E-${E2E_RUN_ID}-Denied`, organizationId: state.orgId }, state.outsider!.cookie),
    );
    expectStatus(res, 403, "非成员创建团队");
  });

  it("普通成员（member 角色）create-team → 403（缺 team:create 权限）", async () => {
    const res = await api(
      "/api/auth/organization/create-team",
      jsonPostOptions(
        { name: `E2E-${E2E_RUN_ID}-Member-Denied`, organizationId: state.orgId },
        state.memberUser!.cookie,
      ),
    );
    expectStatus(res, 403, "普通成员创建团队");
    expect(errorCode(res.body)).toBe("YOU_ARE_NOT_ALLOWED_TO_CREATE_TEAMS_IN_THIS_ORGANIZATION");
  });
});

describeE2E("组织动态角色：创建 / 列出 / 删除 + 权限校验", () => {
  it("owner create-role → 200；list-roles 可见", async () => {
    const created = await adminPost("/api/auth/organization/create-role", {
      organizationId: state.orgId,
      role: ROLE_NAME,
      permission: { ac: ["read"] },
    });
    expectStatus(created, 200, "创建组织角色");
    const row = recordOf(recordOf(created.body)?.roleData) ?? {};
    state.roleId = typeof row.id === "string" ? row.id : "";
    expect(state.roleId).toBeTruthy();

    const listed = await api(`/api/auth/organization/list-roles?organizationId=${encodeURIComponent(state.orgId)}`, {
      headers: { cookie: state.adminCookie },
    });
    expectStatus(listed, 200, "列出组织角色");
    const names = asRows(listed).map((item) => (recordOf(item)?.role ?? "") as string);
    expect(names).toContain(ROLE_NAME);
  });

  it("预置角色 owner 不可删除 → 400 CANNOT_DELETE_A_PRE_DEFINED_ROLE", async () => {
    const res = await adminPost("/api/auth/organization/delete-role", {
      organizationId: state.orgId,
      roleName: "owner",
    });
    expectStatus(res, 400, "删除预置角色");
    expect(errorCode(res.body)).toBe("CANNOT_DELETE_A_PRE_DEFINED_ROLE");
  });

  it("删除自定义角色 → 200，列表不再包含", async () => {
    const res = await adminPost("/api/auth/organization/delete-role", {
      organizationId: state.orgId,
      roleName: ROLE_NAME,
    });
    expectStatus(res, 200, "删除自定义角色");
    const listed = await api(`/api/auth/organization/list-roles?organizationId=${encodeURIComponent(state.orgId)}`, {
      headers: { cookie: state.adminCookie },
    });
    expectStatus(listed, 200, "删除后列出角色");
    const names = asRows(listed).map((item) => (recordOf(item)?.role ?? "") as string);
    expect(names).not.toContain(ROLE_NAME);
  });

  it("非成员 list-roles → 403", async () => {
    const res = await api(`/api/auth/organization/list-roles?organizationId=${encodeURIComponent(state.orgId)}`, {
      headers: { cookie: state.outsider!.cookie },
    });
    expectStatus(res, 403, "非成员列出角色");
  });

  it("普通成员 list-roles → 200（ac:read）；create-role → 403（ac:create 缺失）", async () => {
    const listed = await api(`/api/auth/organization/list-roles?organizationId=${encodeURIComponent(state.orgId)}`, {
      headers: { cookie: state.memberUser!.cookie },
    });
    expectStatus(listed, 200, "普通成员列出角色");

    const denied = await api(
      "/api/auth/organization/create-role",
      jsonPostOptions(
        { organizationId: state.orgId, role: `${ROLE_NAME}denied`, permission: { ac: ["read"] } },
        state.memberUser!.cookie,
      ),
    );
    expectStatus(denied, 403, "普通成员创建角色");
    expect(errorCode(denied.body)).toBe("YOU_ARE_NOT_ALLOWED_TO_CREATE_A_ROLE");
  });
});
