/**
 * 组织成员页 owner 能力回归（问题 2 防重现）。
 *
 * 背景：`/zh-CN/dashboard/organization/@slug/people` 曾被报告「所有者看不到任何操作」。
 * 根因方向是「以 session.activeOrganizationId 作为组织上下文」——slug 路由下
 * 新登录会话没有 active organization 时会退化为空列表 + 无按钮。
 *
 * 因此本用例刻意把管理员 session 的 active_organization_id 清空，再直达
 * `@slug/people`，断言：
 * 1. 成员表渲染真实成员（失败/越权不得静默成空表）——组织上下文必须由路由 slug 解析；
 * 2. owner 可见「邀请成员」且能打开官方邀请对话框；
 * 3. owner 可见行内「更改成员角色」「移除成员」操作。
 *
 * 前置：生产构建服务器（默认 localhost:3100）+ E2E 管理员种子 + DATABASE_URL。
 */
import { randomUUID } from "node:crypto";

import { expect } from "@playwright/test";
import postgres from "postgres";

import { apiSignInCookies, deleteE2EUser } from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

/** 打开数据库连接（每用例短连接，避免测试间泄漏）。 */
function connect() {
  return postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
}

/** 建组织（admin 为 owner）+ 一名普通成员；返回组织 id。 */
async function seedOrganization(
  slug: string,
  name: string,
  adminUserId: string,
  memberUserId: string,
): Promise<string> {
  const sql = connect();
  try {
    const organizationId = randomUUID();
    await sql`
      insert into organization (id, name, slug, parent_id, created_at, updated_at)
      values (${organizationId}, ${name}, ${slug}, null, now(), now())
    `;
    await sql`
      insert into member (id, organization_id, user_id, role, created_at)
      values
        (${randomUUID()}, ${organizationId}, ${adminUserId}, 'owner', now()),
        (${randomUUID()}, ${organizationId}, ${memberUserId}, 'member', now())
    `;
    return organizationId;
  } finally {
    await sql.end();
  }
}

/** 删除组织（member/invitation 级联）。 */
async function deleteOrganization(organizationId: string): Promise<void> {
  const sql = connect();
  try {
    await sql`delete from organization where id = ${organizationId}`;
  } finally {
    await sql.end();
  }
}

/** 读写管理员会话的 active organization（`null` = 新登录会话的真实状态）。 */
async function setAdminActiveOrganization(adminUserId: string, value: string | null): Promise<void> {
  const sql = connect();
  try {
    await sql`update sessions set active_organization_id = ${value} where user_id = ${adminUserId}`;
  } finally {
    await sql.end();
  }
}

/** 读取管理员用户 id。 */
async function readAdminUserId(): Promise<string> {
  const sql = connect();
  try {
    const rows = await sql<{ id: string }[]>`select id from users where email = ${ADMIN_EMAIL}`;
    return rows[0]?.id ?? "";
  } finally {
    await sql.end();
  }
}

test("组织成员页：owner 在 @slug 路由可见邀请与行内操作（不依赖 session.activeOrganizationId）", async ({
  browser,
}) => {
  test.setTimeout(120_000);

  const suffix = Date.now().toString(36);
  const slug = `e2e-people-${suffix}`;
  const name = `E2E People ${suffix}`;
  const memberName = `E2E-people-${suffix}`;

  const adminUserId = await readAdminUserId();
  expect(adminUserId, "未找到 E2E 管理员用户").toBeTruthy();

  const cookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
  const context = await browser.newContext();
  await context.addCookies(cookies);
  const page = await context.newPage();

  // A-55：建号必须走官方管理 API（禁止 SQL 直插）
  const memberEmail = `e2e-people-member-${suffix}@e2e.test`;
  const createdRes = await context.request.post(`${BASE}/api/rpc/users`, {
    data: { email: memberEmail, name: memberName, password: "E2ePassw0rd!", role: "normal-user" },
    headers: { origin: new URL(BASE).origin },
    timeout: 30_000,
  });
  expect(createdRes.status(), "管理 API 建号失败").toBe(201);
  const memberUserId = ((await createdRes.json()) as { id?: string }).id ?? "";
  expect(memberUserId).toBeTruthy();
  const organizationId = await seedOrganization(slug, name, adminUserId, memberUserId);

  try {
    // 回归条件：新登录会话没有 active organization（切换器未选择组织时的真实状态）。
    await setAdminActiveOrganization(adminUserId, null);

    await page.goto(`${BASE}/zh-CN/dashboard/organization/@${slug}/people`, {
      waitUntil: "domcontentloaded",
    });

    // 1. 成员表按路由 slug 取数：真实成员可见（不是静默空表）
    await expect(page.getByRole("table", { name: "成员" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(memberName).first()).toBeVisible({ timeout: 30_000 });
    // 管理员成员行带 owner 角色（组织上下文来自 slug，而非 session.activeOrganizationId）
    await expect(page.getByText("所有者").first()).toBeVisible({ timeout: 30_000 });

    // 2. owner 可见行内操作：编辑成员角色（本人行）+ 移除成员（他人行）
    await expect(page.getByRole("button", { name: "更改成员角色" }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("button", { name: "移除成员" }).first()).toBeVisible();

    // 3. owner 可见邀请入口，并能打开官方邀请对话框
    const invite = page.getByRole("button", { name: "邀请成员" }).first();
    await expect(invite).toBeVisible({ timeout: 30_000 });
    await expect(invite).toBeEnabled();
    await invite.click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });
  } finally {
    await setAdminActiveOrganization(adminUserId, null).catch(() => undefined);
    await context.close();
    await deleteOrganization(organizationId);
    await deleteE2EUser(memberUserId);
  }
});
