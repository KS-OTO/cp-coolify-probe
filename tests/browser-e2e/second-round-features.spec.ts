/**
 * 第二轮新特性浏览器 E2E：官方 Admin / 组织 teams+roles+SSO / phone-number / passkey 入口。
 *
 * 前置：生产构建服务器（默认 localhost:3100，`bun run test:browser` 的 webServer）
 * 与种子管理员；组织由管理员经 oRPC API 创建（真实链路，不直插库）。
 *
 * 真实邮件/短信通道不参与：本文件只验证路由可达与 UI 可操作（发送按钮点击
 * 属于依赖真实通道的用例，已在 tests/e2e/{email-otp,phone-number}.spec.ts
 * 以环境门禁覆盖）。
 */
import { expect, type Browser, type Page } from "@playwright/test";

import { apiSignInCookies, type StoredCookie } from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

test.describe.configure({ mode: "serial" });

let adminCookies: StoredCookie[] = [];
let orgSlug = "";
let orgName = "";

/** 打开带管理员会话的新页面（每次用例独立 context，避免相互跳转污染）。 */
async function openAdminPage(browser: Browser, path: string): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext();
  await context.addCookies(adminCookies);
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
  return { page, close: () => context.close() };
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  adminCookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);

  const context = await browser.newContext();
  await context.addCookies(adminCookies);
  try {
    orgName = `E2E Browser ${Date.now().toString(36)}`;
    const res = await context.request.post(`${BASE}/api/rpc/organizations`, {
      data: { name: orgName, description: "E2E browser second-round features" },
      headers: { origin: new URL(BASE).origin },
      timeout: 30_000,
    });
    expect(res.status(), `创建组织失败: ${await res.text()}`).toBe(201);
    const body = (await res.json()) as { slug?: string };
    orgSlug = body.slug ?? "";
    expect(orgSlug).toBeTruthy();
  } finally {
    await context.close();
  }
});

test("组织团队页：创建团队后列表出现该团队", async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, close } = await openAdminPage(
    browser,
    `/zh-CN/dashboard/organization/@${encodeURIComponent(orgSlug)}/teams`,
  );
  try {
    await expect(page.getByRole("heading", { name: "团队", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "创建团队", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const teamName = `E2E-Team-${Date.now().toString(36)}`;
    await dialog.getByLabel("名称", { exact: true }).fill(teamName);
    await dialog.getByRole("button", { name: "创建团队", exact: true }).click();

    await expect(page.getByText(teamName, { exact: true })).toBeVisible({ timeout: 20_000 });
  } finally {
    await close();
  }
});

test("组织角色页：创建动态角色（含权限勾选）后列表出现", async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, close } = await openAdminPage(
    browser,
    `/zh-CN/dashboard/organization/@${encodeURIComponent(orgSlug)}/roles`,
  );
  try {
    await expect(page.getByRole("heading", { name: "角色", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "创建角色", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const roleName = `e2ebrowser${Date.now().toString(36)}`;
    await dialog.getByLabel("角色名称", { exact: true }).fill(roleName);
    await dialog.getByLabel("Read roles", { exact: true }).check();
    await dialog.getByRole("button", { name: "保存更改", exact: true }).click();

    await expect(page.getByText(roleName, { exact: true })).toBeVisible({ timeout: 20_000 });
  } finally {
    await close();
  }
});

test("组织 SSO 页签：提供方列表与添加入口可达", async ({ browser }) => {
  test.setTimeout(60_000);
  const { page, close } = await openAdminPage(
    browser,
    `/zh-CN/dashboard/organization/@${encodeURIComponent(orgSlug)}/sso`,
  );
  try {
    await expect(page.getByText("SSO 提供方", { exact: true }).first()).toBeVisible();
    const addProvider = page.getByRole("button", { name: "添加 SSO 提供方", exact: true });
    await expect(addProvider).toBeEnabled();
    await addProvider.click();
    await expect(page.getByText("SSO 提供方配置", { exact: true })).toBeVisible();
  } finally {
    await close();
  }
});

test("认证入口：phone-number 表单与 passkey 按钮可达", async ({ browser }) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/zh-CN/auth/phone-number`, { waitUntil: "domcontentloaded" });
    await expect(page.getByPlaceholder("请输入手机号")).toBeVisible();
    await expect(page.getByRole("button", { name: "发送验证码", exact: true })).toBeVisible();

    await page.goto(`${BASE}/zh-CN/auth/sign-in`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: /通行密钥/ })).toBeVisible();
  } finally {
    await context.close();
  }
});
