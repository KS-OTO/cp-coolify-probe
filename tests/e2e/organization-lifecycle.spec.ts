/**
 * E2E 组织管理完整生命周期（管理员 + 普通用户双视角，W13 组织管理验收）
 *
 * 用户故事：管理员在后台创建/删除组织、邀请成员、调整角色；普通用户收到邀请、
 * 接受后进入组织、退出；任何普通用户都不得读取或写入他人组织。
 *
 * 覆盖矩阵（管理员视角 / 用户视角 × 创建/读取/编辑/删除/消费）：
 * - 创建：oRPC `organizations.create` ×2（官方 system action，服务端自动写 owner member）
 * - 读取：管理员 `tree / get / members / invitations`；用户 `/organization/list`、
 *   `get-full-organization`、`list-members`、`list-user-invitations`
 * - 编辑：成员角色 `member → admin`（oRPC 桥接官方 `updateMemberRole`）
 * - 删除：删除组织 B，断言 member / invitation 外键级联与 session active org 清理；
 *   组织 A 保留作对照（「2 条保留 1 条」）
 * - 消费：邀请 `pending → accepted`（含非收件人 403、重复接受 400）、撤销邀请、
 *   `set-active` 切换、`leave` 退出（成员关系删除 + active org 清空）
 *
 * 数据规则（强制）：每种实体至少 2 条；删除/停用只作用于 1 条，另 1 条保留并
 * 断言仍可见（组织 A、已接受邀请）。`E2E_KEEP_DATA` 默认 true（快照见
 * zz-run-snapshot）；仅 `E2E_CLEANUP=1` 时 afterAll 按**精确 ID** 清理本 run 数据。
 *
 * 通道：oRPC OpenAPI（`/api/rpc/**`，管理员会话 Cookie）+ better-auth 官方
 * organization 端点（`/api/auth/organization/**`，用户会话 Cookie）+ DB 直读断言。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  ADMIN_EMAIL,
  BASE_URL,
  E2E_KEEP_DATA,
  E2E_RUN_ID,
  adminSignIn,
  deleteE2EUser,
  e2eEmail,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  recordOf,
} from "./helpers";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

// ── 响应 DTO（测试侧只声明断言需要的字段） ─────────────────────────────────

interface OrgDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  memberCount: number;
}

interface MemberItem {
  id: string;
  memberId: string;
  email: string | null;
  role: string;
}

interface InvitationItem {
  id: string;
  email: string;
  role: string;
  status: string;
}

interface UserInvitationItem {
  id: string;
  organizationId: string;
  organizationName: string | null;
  role: string;
  status: string;
}

interface TreeNode {
  id: string;
  name: string;
  memberCount: number;
  children: TreeNode[];
}

/** 单次 API 调用结果（文本保留用于失败定位） */
interface ApiResult {
  status: number;
  text: string;
  body: unknown;
}

// ── 请求封装 ────────────────────────────────────────────────────────────────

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

/** 状态码断言（失败时附带响应体，便于定位产品/环境问题） */
function expectStatus(result: ApiResult, expected: number, label: string): void {
  expect(
    result.status,
    `${label}：期望 HTTP ${expected}，实际 ${result.status}，响应体=${result.text.slice(0, 300)}`,
  ).toBe(expected);
}

/** better-auth / oRPC 错误码（非对象或缺失时返回空串） */
function errorCode(body: unknown): string {
  const code = recordOf(body)?.code;
  return typeof code === "string" ? code : "";
}

/** DELETE 请求头（oRPC 写方法无 CSRF 插件；Origin 保持与浏览器同源口径） */
function deleteOptions(cookie: string): RequestInit {
  return { method: "DELETE", headers: { origin: process.env.E2E_ORIGIN ?? BASE_URL, cookie } };
}

// ── 外部数据收窄（禁止裸 cast 成员访问） ────────────────────────────────────

function fail(message: string): never {
  throw new Error(message);
}

function textField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" && value.length > 0
    ? value
    : fail(`响应字段 ${key} 缺失/非字符串：${JSON.stringify(record).slice(0, 200)}`);
}

function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  return typeof value === "number"
    ? value
    : fail(`响应字段 ${key} 缺失/非数字：${JSON.stringify(record).slice(0, 200)}`);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readOrg(value: unknown): OrgDetail {
  const record = recordOf(value) ?? fail(`组织详情不是对象：${JSON.stringify(value).slice(0, 200)}`);
  return {
    id: textField(record, "id"),
    name: textField(record, "name"),
    slug: textField(record, "slug"),
    description: typeof record.description === "string" ? record.description : null,
    memberCount: numberField(record, "memberCount"),
  };
}

/** 官方 organization 端点行（`/organization/list`、`set-active` 不含 memberCount） */
function readOrgRef(value: unknown): { id: string; name: string; slug: string } {
  const record = recordOf(value) ?? fail(`组织行不是对象：${JSON.stringify(value).slice(0, 200)}`);
  return {
    id: textField(record, "id"),
    name: textField(record, "name"),
    slug: textField(record, "slug"),
  };
}

function readMember(value: unknown): MemberItem {
  const record = recordOf(value) ?? fail(`成员项不是对象：${JSON.stringify(value).slice(0, 200)}`);
  return {
    id: textField(record, "id"),
    memberId: textField(record, "memberId"),
    email: typeof record.email === "string" ? record.email : null,
    role: textField(record, "role"),
  };
}

function readInvitation(value: unknown): InvitationItem {
  const record = recordOf(value) ?? fail(`邀请项不是对象：${JSON.stringify(value).slice(0, 200)}`);
  return {
    id: textField(record, "id"),
    email: textField(record, "email"),
    role: textField(record, "role"),
    status: textField(record, "status"),
  };
}

function readUserInvitation(value: unknown): UserInvitationItem {
  const record = recordOf(value) ?? fail(`用户邀请项不是对象：${JSON.stringify(value).slice(0, 200)}`);
  return {
    id: textField(record, "id"),
    organizationId: textField(record, "organizationId"),
    organizationName: typeof record.organizationName === "string" ? record.organizationName : null,
    role: textField(record, "role"),
    status: textField(record, "status"),
  };
}

function readTreeNode(value: unknown): TreeNode {
  const record = recordOf(value) ?? fail(`组织树节点不是对象：${JSON.stringify(value).slice(0, 200)}`);
  return {
    id: textField(record, "id"),
    name: textField(record, "name"),
    memberCount: numberField(record, "memberCount"),
    children: asArray(record.children).map(readTreeNode),
  };
}

/** 组织树前序展开（不做层级断言的用例按 ID 定位） */
function flattenTree(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children)]);
}

// ── DB 断言助手（只读；清理仅 E2E_CLEANUP=1 的 afterAll 走精确 ID） ────────

interface DbOrganizationRow {
  id: string;
  name: string;
  slug: string;
}

interface DbMemberRow {
  id: string;
  user_id: string;
  role: string;
}

interface DbInvitationRow {
  id: string;
  email: string;
  status: string;
}

async function readOrgRow(id: string): Promise<DbOrganizationRow | null> {
  const rows = await withE2ESql(
    (sql) => sql<DbOrganizationRow[]>`
      select id, name, slug from organization where id = ${id} limit 1
    `,
  );
  return rows[0] ?? null;
}

async function readMemberRows(organizationId: string): Promise<DbMemberRow[]> {
  return await withE2ESql(
    (sql) => sql<DbMemberRow[]>`
      select id, user_id, role from member
      where organization_id = ${organizationId} order by created_at
    `,
  );
}

async function readInvitationRows(organizationId: string): Promise<DbInvitationRow[]> {
  return await withE2ESql(
    (sql) => sql<DbInvitationRow[]>`
      select id, email, status from invitation
      where organization_id = ${organizationId} order by created_at
    `,
  );
}

async function countUserActiveSessions(userId: string): Promise<number> {
  const rows = await withE2ESql(
    (sql) => sql<{ n: number }[]>`
      select count(*)::int as n from sessions
      where user_id = ${userId} and active_organization_id is not null
    `,
  );
  return rows[0]?.n ?? 0;
}

async function countUserSessionsActiveForOrg(userId: string, organizationId: string): Promise<number> {
  const rows = await withE2ESql(
    (sql) => sql<{ n: number }[]>`
      select count(*)::int as n from sessions
      where user_id = ${userId} and active_organization_id = ${organizationId}
    `,
  );
  return rows[0]?.n ?? 0;
}

async function countSessionsActiveForOrg(organizationId: string): Promise<number> {
  const rows = await withE2ESql(
    (sql) => sql<{ n: number }[]>`
      select count(*)::int as n from sessions where active_organization_id = ${organizationId}
    `,
  );
  return rows[0]?.n ?? 0;
}

/** 清理通道（仅显式 E2E_CLEANUP=1）：按精确 ID 删除并先摘除 session 悬挂引用 */
async function deleteOrganizationById(organizationId: string): Promise<void> {
  await withE2ESql(async (sql) => {
    await sql`update sessions set active_organization_id = null where active_organization_id = ${organizationId}`;
    await sql`delete from organization where id = ${organizationId}`;
  });
}

// ── 用例状态 ────────────────────────────────────────────────────────────────

let adminCookie = "";
let adminId = "";
let user: { id: string; email: string; cookie: string };
let orgA: OrgDetail;
let orgB: OrgDetail;
/** A 中普通用户的 member 行 ID（官方改角色/校验用） */
let userMemberId = "";
/** A → 普通用户的邀请（接受后保留为对照） */
let userInvitationId = "";
/** A 中被撤销的邀请（撤销后保留为 canceled 对照） */
let canceledInvitationId = "";
/** B 的待处理邀请（删除组织时断言级联） */
let pendingInvitationBId = "";

const ORG_A_NAME = `E2E-${E2E_RUN_ID}-Org-A`;
const ORG_B_NAME = `E2E-${E2E_RUN_ID}-Org-B`;
const PENDING_EMAIL_B = e2eEmail("org-b-pending");
const CANCEL_EMAIL_A = e2eEmail("org-a-cancel");
const DENIED_INVITE_EMAIL = e2eEmail("org-denied-invite");

/** 管理员创建组织（system action 只接受 name/description；slug 由名称派生） */
async function createOrgViaAdmin(name: string, description: string): Promise<OrgDetail> {
  const result = await api("/api/rpc/organizations", jsonPostOptions({ name, description }, adminCookie));
  expectStatus(result, 201, `管理员创建组织 ${name}`);
  const org = readOrg(result.body);
  expect(org.name, "创建响应组织名回读").toBe(name);
  expect(org.description, "创建响应描述（metadata 回读）").toBe(description);
  expect(org.memberCount, "创建后成员数（system action 自动写 owner）").toBe(1);
  return org;
}

beforeAll(async () => {
  if (!E.ready) return;
  const health = await api("/api/health");
  expectStatus(health, 200, "服务健康检查 /api/health");

  adminCookie = await adminSignIn();
  const adminRows = await withE2ESql(
    (sql) => sql<{ id: string }[]>`
      select id from users where lower(email) = lower(${ADMIN_EMAIL}) limit 1
    `,
  );
  adminId = adminRows[0]?.id ?? "";
  if (!adminId) throw new Error(`未找到管理员用户行：${ADMIN_EMAIL}`);

  user = await provisionUser("org-lifecycle");
  expect(user.cookie.length, "普通用户会话 Cookie 非空（verify-email 建会话）").toBeGreaterThan(0);

  orgA = await createOrgViaAdmin(ORG_A_NAME, `组织 A（E2E ${E2E_RUN_ID}）`);
  orgB = await createOrgViaAdmin(ORG_B_NAME, `组织 B（E2E ${E2E_RUN_ID}）`);
  expect(orgA.slug, "两个组织 slug 必须不同").not.toBe(orgB.slug);
});

afterAll(async () => {
  if (!E.ready) return;
  if (!E2E_KEEP_DATA) {
    // 显式清理模式：只按本次精确 ID 删除，不触碰其它 run 的数据
    try {
      if (orgB?.id) await deleteOrganizationById(orgB.id);
      if (orgA?.id) await deleteOrganizationById(orgA.id);
    } catch (error) {
      console.warn("⚠️ 组织 E2E 清理失败:", error);
    }
  }
  if (user?.id) await deleteE2EUser(user.id).catch(() => {});
});

describeE2E("E2E 组织管理生命周期（管理员 + 普通用户）", () => {
  it("1. 管理员创建 2 个组织：组织树可见、详情可读、slug 唯一", async () => {
    const tree = await api("/api/rpc/organizations/tree", {
      headers: { cookie: adminCookie },
    });
    expectStatus(tree, 200, "管理员读取组织树");
    const nodes = flattenTree(asArray(tree.body).map(readTreeNode));
    const ids = nodes.map((node) => node.id);
    expect(ids, `组织树应包含组织 A（${orgA.id}）`).toContain(orgA.id);
    expect(ids, `组织树应包含组织 B（${orgB.id}）`).toContain(orgB.id);

    const nodeA = nodes.find((node) => node.id === orgA.id);
    expect(nodeA?.memberCount, "组织 A 树节点成员数（owner 1 人）").toBe(1);
    expect(nodes.find((node) => node.id === orgB.id)?.memberCount, "组织 B 树节点成员数").toBe(1);

    const rowA = await readOrgRow(orgA.id);
    expect(rowA?.name, "DB organization.name（A）").toBe(ORG_A_NAME);
    expect(rowA?.slug, "DB organization.slug 与响应一致（A）").toBe(orgA.slug);
    const rowB = await readOrgRow(orgB.id);
    expect(rowB?.name, "DB organization.name（B）").toBe(ORG_B_NAME);
    expect(rowA?.slug, "DB 中两个组织 slug 必须不同").not.toBe(rowB?.slug);

    const detail = await api(`/api/rpc/organizations/${orgA.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(detail, 200, "管理员读取组织 A 详情");
    const detailOrg = readOrg(detail.body);
    expect(detailOrg.name, "组织 A 详情名称").toBe(ORG_A_NAME);
    expect(detailOrg.slug, "组织 A 详情 slug").toBe(orgA.slug);
    expect(detailOrg.description, "组织 A 详情描述（metadata）").toBe(`组织 A（E2E ${E2E_RUN_ID}）`);
    expect(detailOrg.memberCount, "组织 A 详情成员数").toBe(1);
  });

  it("2. 服务端自动写 owner member（官方 createOrganization system action）", async () => {
    for (const org of [orgA, orgB]) {
      const rows = await readMemberRows(org.id);
      expect(rows.length, `组织 ${org.name} 创建后应恰有 1 个 owner member`).toBe(1);
      expect(rows[0]?.user_id, `组织 ${org.name} member.user_id = 操作者`).toBe(adminId);
      expect(rows[0]?.role, `组织 ${org.name} member.role`).toBe("owner");
    }

    const members = await api(`/api/rpc/organizations/${orgA.id}/members`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(members, 200, "管理员读取组织 A 成员列表");
    const list = asArray(members.body).map(readMember);
    expect(list.length, "组织 A 成员列表长度").toBe(1);
    expect(list[0]?.id, "组织 A 成员用户 ID = 管理员").toBe(adminId);
    expect(list[0]?.role, "组织 A 成员组织角色").toBe("owner");
  });

  it("3. 邀请普通用户加入组织 A：邀请 pending，用户侧可见", async () => {
    const created = await api(
      `/api/rpc/organizations/${orgA.id}/invitations`,
      jsonPostOptions({ email: user.email, role: "member" }, adminCookie),
    );
    expectStatus(created, 201, "管理员邀请普通用户加入组织 A");
    const invitation = readInvitation(created.body);
    expect(invitation.email, "邀请邮箱").toBe(user.email);
    expect(invitation.role, "邀请组织角色").toBe("member");
    expect(invitation.status, "新建邀请状态").toBe("pending");
    userInvitationId = invitation.id;

    const adminList = await api(`/api/rpc/organizations/${orgA.id}/invitations`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(adminList, 200, "管理员读取组织 A 邀请列表");
    const invited = asArray(adminList.body)
      .map(readInvitation)
      .find((row) => row.id === userInvitationId);
    expect(invited?.status, "管理员视角邀请状态").toBe("pending");

    const userList = await api("/api/auth/organization/list-user-invitations", {
      headers: { cookie: user.cookie },
    });
    expectStatus(userList, 200, "普通用户读取待处理邀请");
    const mine = asArray(userList.body)
      .map(readUserInvitation)
      .find((row) => row.id === userInvitationId);
    expect(mine?.organizationId, "用户侧邀请所属组织 = A").toBe(orgA.id);
    expect(mine?.organizationName, "用户侧邀请组织名 = A").toBe(ORG_A_NAME);
    expect(mine?.status, "用户侧邀请状态").toBe("pending");
  });

  it("4. 非收件人接受邀请 → 403，邀请保持 pending", async () => {
    const res = await api(
      "/api/auth/organization/accept-invitation",
      jsonPostOptions({ invitationId: userInvitationId }, adminCookie),
    );
    expectStatus(res, 403, "管理员（非收件人）接受普通用户的邀请");
    expect(errorCode(res.body), "非收件人错误码").toBe("YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION");

    const rows = await readInvitationRows(orgA.id);
    expect(rows.find((row) => row.id === userInvitationId)?.status, "邀请状态未被篡改").toBe("pending");
    const members = await readMemberRows(orgA.id);
    expect(members.length, "非收件人接受不会建立成员关系").toBe(1);
  });

  it("5. 普通用户接受邀请：成员建立、active org=A、管理员成员列表可见", async () => {
    const accepted = await api(
      "/api/auth/organization/accept-invitation",
      jsonPostOptions({ invitationId: userInvitationId }, user.cookie),
    );
    expectStatus(accepted, 200, "普通用户接受邀请");
    const acceptedBody = recordOf(accepted.body);
    expect(recordOf(acceptedBody?.member)?.role, "accept 响应 member.role").toBe("member");
    expect(recordOf(acceptedBody?.invitation)?.status, "accept 响应 invitation.status").toBe("accepted");

    const members = await readMemberRows(orgA.id);
    expect(members.length, "接受后组织 A 成员数（owner + member）").toBe(2);
    const userMember = members.find((row) => row.user_id === user.id);
    expect(userMember?.role, "组织 A 中普通用户角色").toBe("member");
    userMemberId = userMember?.id ?? "";
    expect(userMemberId.length, "普通用户 member 行 ID 非空").toBeGreaterThan(0);
    expect(
      (await readInvitationRows(orgA.id)).find((row) => row.id === userInvitationId)?.status,
      "DB 邀请状态 pending → accepted",
    ).toBe("accepted");

    const adminMembers = await api(`/api/rpc/organizations/${orgA.id}/members`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(adminMembers, 200, "管理员读取接受后的成员列表");
    const adminList = asArray(adminMembers.body).map(readMember);
    expect(adminList.length, "管理员视角成员数").toBe(2);
    expect(adminList.find((row) => row.id === user.id)?.role, "管理员视角普通用户角色 = member").toBe("member");

    const detail = await api(`/api/rpc/organizations/${orgA.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(detail, 200, "管理员读取组织 A 详情（成员数变化）");
    expect(readOrg(detail.body).memberCount, "组织 A memberCount").toBe(2);

    const userOrgs = await api("/api/auth/organization/list", {
      headers: { cookie: user.cookie },
    });
    expectStatus(userOrgs, 200, "普通用户组织列表");
    const userOrgIds = asArray(userOrgs.body).map((row) => readOrgRef(row).id);
    expect(userOrgIds, "用户组织列表包含已加入的组织 A").toContain(orgA.id);
    expect(userOrgIds, "用户组织列表不包含未加入的组织 B").not.toContain(orgB.id);

    const full = await api(`/api/auth/organization/get-full-organization?organizationId=${orgA.id}`, {
      headers: { cookie: user.cookie },
    });
    expectStatus(full, 200, "普通用户读取组织 A 完整信息");
    expect(asArray(recordOf(full.body)?.members).length, "组织 A 完整信息成员数").toBe(2);

    expect(await countUserSessionsActiveForOrg(user.id, orgA.id), "接受邀请后会话 active org = A").toBeGreaterThan(0);
  });

  it("6. 邀请状态机：已接受邀请重复接受 → 400", async () => {
    const res = await api(
      "/api/auth/organization/accept-invitation",
      jsonPostOptions({ invitationId: userInvitationId }, user.cookie),
    );
    expectStatus(res, 400, "重复接受已接受的邀请");
    expect(errorCode(res.body), "重复接受错误码").toBe("INVITATION_NOT_FOUND");
    expect((await readMemberRows(orgA.id)).length, "重复接受不产生第二条成员关系").toBe(2);
    expect(
      (await readInvitationRows(orgA.id)).find((row) => row.id === userInvitationId)?.status,
      "邀请状态保持 accepted",
    ).toBe("accepted");
  });

  it("7. 组织内越权：member 不可发邀请、不可自提权（官方组织 RBAC）", async () => {
    const invite = await api(
      "/api/auth/organization/invite-member",
      jsonPostOptions({ email: DENIED_INVITE_EMAIL, role: "member", organizationId: orgA.id }, user.cookie),
    );
    expectStatus(invite, 403, "member 角色向组织 A 发邀请");
    expect(errorCode(invite.body), "member 发邀请错误码").toBe(
      "YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION",
    );

    const promote = await api(
      "/api/auth/organization/update-member-role",
      jsonPostOptions({ organizationId: orgA.id, memberId: userMemberId, role: "owner" }, user.cookie),
    );
    expectStatus(promote, 403, "member 角色把自己提权为 owner");
    expect(errorCode(promote.body), "自提权错误码").toBe("YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER");

    expect(
      (await readMemberRows(orgA.id)).find((row) => row.user_id === user.id)?.role,
      "越权尝试后角色仍为 member",
    ).toBe("member");
    const invitations = await readInvitationRows(orgA.id);
    expect(invitations.length, "越权尝试不产生新邀请").toBe(1);
    expect(invitations[0]?.status, "既有邀请仍为 accepted").toBe("accepted");
  });

  it("8. 管理员修改成员角色 member → admin，双视角生效", async () => {
    const activate = await api(
      "/api/auth/organization/set-active",
      jsonPostOptions({ organizationId: orgA.id }, user.cookie),
    );
    expectStatus(activate, 200, "普通用户切换 active org = A");
    expect(readOrgRef(activate.body).id, "set-active 返回组织 A").toBe(orgA.id);

    const patch = await api(`/api/rpc/organizations/${orgA.id}/members/${userMemberId}`, {
      ...jsonPostOptions({ role: "admin" }, adminCookie),
      method: "PATCH",
    });
    expectStatus(patch, 200, "管理员修改普通用户组织角色为 admin");
    expect(recordOf(patch.body)?.id, "memberRole 输出被操作 member ID").toBe(userMemberId);

    const members = await api(`/api/rpc/organizations/${orgA.id}/members`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(members, 200, "管理员读取改角色后的成员列表");
    const updated = asArray(members.body)
      .map(readMember)
      .find((row) => row.id === user.id);
    expect(updated?.role, "管理员视角普通用户角色 = admin").toBe("admin");
    expect((await readMemberRows(orgA.id)).find((row) => row.user_id === user.id)?.role, "DB member.role = admin").toBe(
      "admin",
    );

    const activeRole = await api("/api/auth/organization/get-active-member-role", {
      headers: { cookie: user.cookie },
    });
    expectStatus(activeRole, 200, "普通用户读取自身组织角色");
    expect(recordOf(activeRole.body)?.role, "用户侧组织角色 = admin").toBe("admin");
  });

  it("9. 撤销邀请：取消 1 条、保留已接受 1 条（对照仍可见）", async () => {
    const created = await api(
      `/api/rpc/organizations/${orgA.id}/invitations`,
      jsonPostOptions({ email: CANCEL_EMAIL_A, role: "member" }, adminCookie),
    );
    expectStatus(created, 201, "管理员创建待撤销邀请");
    canceledInvitationId = readInvitation(created.body).id;

    const canceled = await api(
      `/api/rpc/organizations/${orgA.id}/invitations/${canceledInvitationId}`,
      deleteOptions(adminCookie),
    );
    expectStatus(canceled, 204, "管理员撤销待处理邀请");

    const rows = await readInvitationRows(orgA.id);
    expect(rows.length, "组织 A 邀请总数（accepted + canceled）").toBe(2);
    expect(rows.find((row) => row.id === canceledInvitationId)?.status, "被撤销邀请状态 = canceled").toBe("canceled");
    expect(rows.find((row) => row.id === userInvitationId)?.status, "对照邀请（已接受）仍为 accepted").toBe("accepted");

    const adminList = await api(`/api/rpc/organizations/${orgA.id}/invitations`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(adminList, 200, "管理员读取撤销后的邀请列表");
    const list = asArray(adminList.body).map(readInvitation);
    expect(list.length, "管理员视角邀请总数").toBe(2);
    expect(list.find((row) => row.id === userInvitationId)?.status, "对照邀请仍可见").toBe("accepted");

    const userList = await api("/api/auth/organization/list-user-invitations", {
      headers: { cookie: user.cookie },
    });
    expectStatus(userList, 200, "普通用户待处理邀请列表");
    const pendingIds = asArray(userList.body)
      .map(readUserInvitation)
      .map((row) => row.id);
    expect(pendingIds, "已撤销邀请不再出现在用户待处理列表").not.toContain(canceledInvitationId);
  });

  it("10. 横向越权：普通用户不可读取/切换他人组织 B", async () => {
    const userOrgs = await api("/api/auth/organization/list", {
      headers: { cookie: user.cookie },
    });
    expectStatus(userOrgs, 200, "普通用户组织列表（越权前）");
    const ids = asArray(userOrgs.body).map((row) => readOrgRef(row).id);
    expect(ids, "用户组织列表不包含组织 B").not.toContain(orgB.id);

    const foreign = await api(`/api/auth/organization/get-full-organization?organizationId=${orgB.id}`, {
      headers: { cookie: user.cookie },
    });
    expectStatus(foreign, 403, "普通用户读取他人组织 B 完整信息");
    expect(errorCode(foreign.body), "读取他人组织错误码").toBe("USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION");
    expect(await countUserActiveSessions(user.id), "官方实现：越权读取失败会清空调用者 active org（无悬挂引用）").toBe(
      0,
    );

    const switchOrg = await api(
      "/api/auth/organization/set-active",
      jsonPostOptions({ organizationId: orgB.id }, user.cookie),
    );
    expectStatus(switchOrg, 403, "普通用户切换 active org 到他人组织 B");
    expect(errorCode(switchOrg.body), "切换他人组织错误码").toBe("USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION");
    expect(await countUserActiveSessions(user.id), "切换失败后 active org 仍为空").toBe(0);

    const foreignMembers = await api(`/api/auth/organization/list-members?organizationId=${orgB.id}`, {
      headers: { cookie: user.cookie },
    });
    expectStatus(foreignMembers, 403, "普通用户读取他人组织 B 成员列表");
    expect(errorCode(foreignMembers.body), "读取他人成员列表错误码").toBe("YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION");

    const adminMembersB = await api(`/api/rpc/organizations/${orgB.id}/members`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(adminMembersB, 200, "越权尝试后管理员仍可读取组织 B");
    expect(asArray(adminMembersB.body).map(readMember).length, "组织 B 成员未被越权篡改").toBe(1);

    const restore = await api(
      "/api/auth/organization/set-active",
      jsonPostOptions({ organizationId: orgA.id }, user.cookie),
    );
    expectStatus(restore, 200, "普通用户恢复 active org = A");
    expect(readOrgRef(restore.body).id, "恢复后的 active org").toBe(orgA.id);
    expect(await countUserSessionsActiveForOrg(user.id, orgA.id), "恢复后会话 active org = A").toBeGreaterThan(0);
  });

  it("11. 纵向越权：普通用户不可调用平台组织管理端点", async () => {
    const attempts: { path: string; init: RequestInit; label: string }[] = [
      {
        path: "/api/rpc/organizations/tree",
        init: { headers: { cookie: user.cookie } },
        label: "组织树",
      },
      {
        path: `/api/rpc/organizations/${orgA.id}`,
        init: { headers: { cookie: user.cookie } },
        label: "组织详情",
      },
      {
        path: `/api/rpc/organizations/${orgA.id}/members`,
        init: { headers: { cookie: user.cookie } },
        label: "成员列表",
      },
      {
        path: `/api/rpc/organizations/${orgA.id}/invitations`,
        init: { headers: { cookie: user.cookie } },
        label: "邀请列表",
      },
      {
        path: "/api/rpc/organizations",
        init: jsonPostOptions({ name: `E2E-${E2E_RUN_ID}-Denied` }, user.cookie),
        label: "创建组织",
      },
      {
        path: `/api/rpc/organizations/${orgB.id}`,
        init: deleteOptions(user.cookie),
        label: "删除组织",
      },
      {
        path: `/api/rpc/organizations/${orgA.id}/members/${userMemberId}`,
        init: { ...jsonPostOptions({ role: "owner" }, user.cookie), method: "PATCH" },
        label: "修改成员角色",
      },
    ];

    for (const attempt of attempts) {
      const res = await api(attempt.path, attempt.init);
      expectStatus(res, 403, `普通用户尝试「${attempt.label}」`);
      expect(errorCode(res.body), `「${attempt.label}」错误码`).toBe("FORBIDDEN");
    }

    const orgBAfter = await api(`/api/rpc/organizations/${orgB.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(orgBAfter, 200, "越权删除尝试后组织 B 仍存在");
    expect(readOrg(orgBAfter.body).memberCount, "组织 B 成员数未受越权影响").toBe(1);
    expect(
      (await readMemberRows(orgA.id)).find((row) => row.user_id === user.id)?.role,
      "越权改角色后用户仍为 admin（未被提权为 owner）",
    ).toBe("admin");
  });

  it("12. 普通用户退出组织 A：成员删除、active org 清空、组织 A 保留", async () => {
    const activate = await api(
      "/api/auth/organization/set-active",
      jsonPostOptions({ organizationId: orgA.id }, user.cookie),
    );
    expectStatus(activate, 200, "退出前确认 active org = A");
    expect(await countUserSessionsActiveForOrg(user.id, orgA.id), "退出前会话 active org = A").toBeGreaterThan(0);

    const left = await api("/api/auth/organization/leave", jsonPostOptions({ organizationId: orgA.id }, user.cookie));
    expectStatus(left, 200, "普通用户退出组织 A");
    expect(recordOf(left.body)?.role, "leave 返回被删除成员角色").toBe("admin");

    const members = await readMemberRows(orgA.id);
    expect(members.length, "退出后组织 A 仅剩 owner").toBe(1);
    expect(
      members.some((row) => row.user_id === user.id),
      "退出后成员关系已删除",
    ).toBe(false);
    expect(await countUserSessionsActiveForOrg(user.id, orgA.id), "退出后会话 active org 已清空（无残留）").toBe(0);
    expect(await countUserActiveSessions(user.id), "退出后该用户无任何 active org").toBe(0);

    const adminMembers = await api(`/api/rpc/organizations/${orgA.id}/members`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(adminMembers, 200, "管理员读取退出后的成员列表");
    const list = asArray(adminMembers.body).map(readMember);
    expect(list.length, "管理员视角成员数回到 1").toBe(1);
    expect(list[0]?.id, "保留的对照成员为管理员 owner").toBe(adminId);
    expect(list[0]?.role, "保留成员角色 owner").toBe("owner");

    const detail = await api(`/api/rpc/organizations/${orgA.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(detail, 200, "组织 A 未被退出操作删除");
    expect(readOrg(detail.body).memberCount, "组织 A memberCount 回到 1").toBe(1);

    const userOrgs = await api("/api/auth/organization/list", {
      headers: { cookie: user.cookie },
    });
    expectStatus(userOrgs, 200, "退出后用户组织列表");
    expect(
      asArray(userOrgs.body).map((row) => readOrgRef(row).id),
      "退出后用户组织列表不再包含组织 A",
    ).not.toContain(orgA.id);

    const denied = await api(`/api/auth/organization/get-full-organization?organizationId=${orgA.id}`, {
      headers: { cookie: user.cookie },
    });
    expectStatus(denied, 403, "退出后用户不可再读取组织 A");
    expect(errorCode(denied.body), "退出后读取原组织错误码").toBe("USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION");

    const noActive = await api("/api/auth/organization/get-organization", {
      headers: { cookie: user.cookie },
    });
    expectStatus(noActive, 200, "无 active org 时读取当前组织");
    expect(noActive.body, "无 active org 返回 null").toBeNull();

    expect(await readOrgRow(orgA.id), "组织 A 作为对照保留在 DB").not.toBeNull();
    const invitations = await readInvitationRows(orgA.id);
    expect(invitations.length, "组织 A 邀请历史保留（accepted + canceled）").toBe(2);
    expect(invitations.find((row) => row.id === userInvitationId)?.status, "已接受邀请历史保留").toBe("accepted");
  });

  it("13. 管理员删除组织 B：成员/邀请级联、active org 清理、组织 A 保留对照", async () => {
    const invited = await api(
      `/api/rpc/organizations/${orgB.id}/invitations`,
      jsonPostOptions({ email: PENDING_EMAIL_B, role: "member" }, adminCookie),
    );
    expectStatus(invited, 201, "管理员为组织 B 创建待处理邀请（级联对象）");
    pendingInvitationBId = readInvitation(invited.body).id;
    const invitationsBeforeDelete = await readInvitationRows(orgB.id);
    expect(invitationsBeforeDelete.length, "组织 B 邀请数").toBe(1);
    expect(invitationsBeforeDelete[0]?.id, "组织 B 待处理邀请行 ID").toBe(pendingInvitationBId);
    expect(invitationsBeforeDelete[0]?.status, "组织 B 邀请状态").toBe("pending");

    const activate = await api(
      "/api/auth/organization/set-active",
      jsonPostOptions({ organizationId: orgB.id }, adminCookie),
    );
    expectStatus(activate, 200, "管理员切换 active org = B（构造幽灵引用）");
    expect(readOrgRef(activate.body).id, "set-active 返回组织 B").toBe(orgB.id);
    expect(await countUserSessionsActiveForOrg(adminId, orgB.id), "删除前管理员会话 active org = B").toBeGreaterThan(0);

    const deleted = await api(`/api/rpc/organizations/${orgB.id}`, deleteOptions(adminCookie));
    expectStatus(deleted, 204, "管理员删除组织 B");
    expect(deleted.text, "204 无响应体").toBe("");

    expect(await readOrgRow(orgB.id), "组织 B DB 行已删除").toBeNull();
    expect((await readMemberRows(orgB.id)).length, "组织 B 成员行被外键级联删除").toBe(0);
    expect((await readInvitationRows(orgB.id)).length, "组织 B 邀请行被外键级联删除").toBe(0);
    expect(
      await countSessionsActiveForOrg(orgB.id),
      "删除后无任何会话残留 active org = B（覆盖 caller 以外的会话）",
    ).toBe(0);

    const gone = await api(`/api/rpc/organizations/${orgB.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(gone, 404, "管理员读取已删除组织 B");
    expect(errorCode(gone.body), "已删除组织错误码").toBe("NOT_FOUND");

    const goneOfficial = await api(`/api/auth/organization/get-full-organization?organizationId=${orgB.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(goneOfficial, 400, "官方端点读取已删除组织 B");
    expect(errorCode(goneOfficial.body), "官方端点已删除组织错误码").toBe("ORGANIZATION_NOT_FOUND");

    const tree = await api("/api/rpc/organizations/tree", {
      headers: { cookie: adminCookie },
    });
    expectStatus(tree, 200, "删除后管理员读取组织树");
    const ids = flattenTree(asArray(tree.body).map(readTreeNode)).map((node) => node.id);
    expect(ids, "组织树不再包含组织 B").not.toContain(orgB.id);
    expect(ids, "组织树仍包含对照组织 A").toContain(orgA.id);

    // 「2 条保留 1 条」：组织 A 及其成员/邀请历史完整保留
    const rowA = await readOrgRow(orgA.id);
    expect(rowA?.name, "对照组织 A 仍存在").toBe(ORG_A_NAME);
    const detailA = await api(`/api/rpc/organizations/${orgA.id}`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(detailA, 200, "对照组织 A 详情可读");
    expect(readOrg(detailA.body).memberCount, "对照组织 A memberCount（仅 owner）").toBe(1);

    const membersA = await api(`/api/rpc/organizations/${orgA.id}/members`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(membersA, 200, "对照组织 A 成员列表");
    const listA = asArray(membersA.body).map(readMember);
    expect(listA.length, "对照组织 A 成员数").toBe(1);
    expect(listA[0]?.role, "对照组织 A 保留 owner 成员").toBe("owner");

    const invitationsA = await api(`/api/rpc/organizations/${orgA.id}/invitations`, {
      headers: { cookie: adminCookie },
    });
    expectStatus(invitationsA, 200, "对照组织 A 邀请列表");
    const listInvs = asArray(invitationsA.body).map(readInvitation);
    expect(listInvs.length, "对照组织 A 邀请历史保留").toBe(2);
    expect(listInvs.find((row) => row.id === userInvitationId)?.status, "对照邀请仍 accepted").toBe("accepted");
    expect(listInvs.find((row) => row.id === canceledInvitationId)?.status, "撤销记录仍 canceled").toBe("canceled");
  });
  it("14. 组织 API Key：管理员签发→租户只读→用户契约拒绝→吊销失效", async () => {
    const created = await api(
      "/api/auth/api-key/create",
      jsonPostOptions(
        {
          name: `E2E-${E2E_RUN_ID.slice(-8)}-key`,
          configId: "organization",
          organizationId: orgA.id,
        },
        adminCookie,
      ),
    );
    expectStatus(created, 200, "管理员签发组织 API Key");
    const createdBody = recordOf(created.body) ?? {};
    const key = typeof createdBody.key === "string" ? createdBody.key : "";
    const keyId = typeof createdBody.id === "string" ? createdBody.id : "";
    expect(key.startsWith("cp_org_"), "组织 Key 前缀").toBe(true);
    expect(keyId, "组织 Key 行 ID").not.toBe("");

    const authHeaders = { authorization: `Bearer ${key}` };
    const profile = await api("/api/rpc/organization-api/profile", { headers: authHeaders });
    expectStatus(profile, 200, "组织 Key 读取租户资料");
    expect(readOrg(profile.body).id, "租户资料归属组织 A").toBe(orgA.id);

    const members = await api("/api/rpc/organization-api/members", { headers: authHeaders });
    expectStatus(members, 200, "组织 Key 读取成员");
    const memberItems = asArray(recordOf(members.body)?.items);
    expect(memberItems.length, "组织 A 成员数").toBe(1);
    expect(recordOf(memberItems[0])?.userId, "组织 Key 读取的成员归属管理员").toBe(adminId);

    const users = await api("/api/rpc/users", { headers: authHeaders });
    expect([401, 403], "组织 Key 不得进入平台用户契约").toContain(users.status);

    const revoked = await api(
      "/api/auth/api-key/delete",
      jsonPostOptions({ keyId, configId: "organization" }, adminCookie),
    );
    expectStatus(revoked, 200, "管理员吊销组织 Key");

    const afterRevoke = await api("/api/rpc/organization-api/profile", { headers: authHeaders });
    expect(afterRevoke.status, "吊销后组织 Key 失效").toBe(401);
  });
});
