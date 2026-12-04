/**
 * better-auth 1.7.14 / better-auth-ui 1.7.32 升级后的用户故事级 E2E。
 *
 * 覆盖真实代码路径（真实 DB + 真实 better-auth API + 真实客户端组件），禁止 mock：
 * 1. 登录页：官方 SignIn + 魔法链接入口可见；UI 表单登录进入 dashboard
 * 2. 侧边栏官方 OrganizationSwitcher：展开可见、折叠隐藏
 * 3. 设置页官方 Settings：账户/安全/组织三个标签可见，组织标签导航生效
 * 4. 组织管理页：无激活组织时跳转「设置-组织」并显示空状态
 * 5. 邀请接受页：无效 invitationId 显示官方不可用状态
 * 6. API Keys 设置页：官方卡片与创建入口可见
 * 7. 安全设置：两步验证卡片 + 危险操作区（官方组件）可见
 * 8. 魔法链接视图：官方表单可达且可返回密码登录
 *
 * 前置：生产构建服务器（默认 localhost:3100）；种子管理员
 * admin@local.dev / Admin12345!；DATABASE_URL 可直连。
 */
import { expect, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";

import { apiSignInCookies, waitForSignInSlot, type StoredCookie } from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

/**
 * 邮件投递能力门（`capabilities.magicLinkEnabled` = outbox 装配 **且** 真实可投递）。
 *
 * 无「启用中的邮件提供方」时官方 UI 按 fail-safe 隐藏魔法链接入口——这是
 * 设计行为，不是回归。断言因此分两支：有提供方 → 入口可见；无提供方 →
 * 入口必须不存在（反过来锁定 fail-safe 语义）。
 */
async function hasEnabledEmailProvider(): Promise<boolean> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
  try {
    const rows = await sql`select count(*)::int as n from email_providers where enabled`;
    return (rows[0]?.n ?? 0) > 0;
  } finally {
    await sql.end();
  }
}
/** 能力门结果（beforeAll 求值；Playwright 以 CJS 载入 spec，不能用顶层 await） */
let emailReady = false;

let adminCookies: StoredCookie[] = [];

/** 注入管理员会话并打开指定后台页。 */
async function openWithSession(page: Page, path: string): Promise<void> {
  await page.context().addCookies(adminCookies);
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
}

/** 等待 dashboard 客户端 hydration 完成（侧边栏用户卡/切换器出现）。 */
async function waitForSidebar(page: Page): Promise<void> {
  await expect(page.locator('[data-sidebar="header"]').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-sidebar="header"] button').first()).toBeEnabled({
    timeout: 30_000,
  });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  test.setTimeout(120_000);
  adminCookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
  emailReady = await hasEnabledEmailProvider();
});

test("登录页展示魔法链接入口，UI 表单登录进入 dashboard", async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    let loggedIn = false;
    for (let attempt = 0; attempt < 3 && !loggedIn; attempt += 1) {
      await page.goto(`${BASE}/zh-CN/auth/sign-in`, { waitUntil: "domcontentloaded" });
      // 线上 EdgeOne/慢网络：等待官方表单 hydration 完成，避免原生 GET 提交
      await page.waitForTimeout(2500);

      // 官方 SignIn 表单 + 魔法链接插件按钮（真实插件注册，非 mock）
      await expect(page.locator("#email")).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("#password")).toBeVisible();
      // 能力门：有可用邮件提供方 → 入口可见；否则必须不存在（fail-safe）
      const magicEntry = page.getByText(/邮件登录/).first();
      if (emailReady) {
        await expect(magicEntry).toBeVisible();
      } else {
        await expect(magicEntry).toHaveCount(0);
      }

      await page.locator("#email").fill(ADMIN_EMAIL);
      await page.locator("#password").fill(ADMIN_PASSWORD);
      await waitForSignInSlot();

      const nav = page.waitForURL(/\/zh-CN\/dashboard/, { timeout: 45_000 });
      await page.getByRole("button", { name: /^登录$/ }).click();
      try {
        await nav;
        await expect(page.locator('[data-sidebar="header"]')).toBeVisible({ timeout: 30_000 });
        loggedIn = true;
      } catch {
        // 原生 GET 提交/网络超时 → 重载重试
        if (!/[?&](email|password)=/.test(page.url())) {
          await page.waitForTimeout(3_000);
        }
      }
    }
    expect(loggedIn, `UI 登录失败（3 次尝试）: ${page.url()}`).toBe(true);
  } finally {
    await context.close();
  }
});

test("侧边栏顶部仅组织切换器，不重复用户头像", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/zh-CN/dashboard");
    await waitForSidebar(page);

    const headerButton = page.locator('[data-sidebar="header"] button').first();
    await expect(headerButton).toBeVisible();
    // 顶部为组织切换器（组织图标 + 文案），不再重复展示用户头像
    await expect(page.getByTestId("organization-switcher-trigger")).toBeVisible();
    await expect(page.getByTestId("organization-switcher-trigger")).toContainText(/组织|Organization/);
    await expect(
      page.locator(
        '[data-sidebar="header"] [data-slot="avatar-image"], [data-sidebar="header"] [data-slot="avatar-fallback"]',
      ),
    ).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("官方 Settings：账户/安全/组织标签可见，组织标签导航生效", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/zh-CN/dashboard/settings/account");

    await expect(page.getByRole("tab", { name: /账户/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("tab", { name: /安全/ })).toBeVisible();
    const organizationsTab = page.getByRole("tab", { name: /组织/ });
    await expect(organizationsTab).toBeVisible();

    await organizationsTab.click();
    await page.waitForURL(/\/zh-CN\/dashboard\/settings\/organizations/, { timeout: 15_000 });
    await expect(page.getByRole("tab", { name: /组织/ })).toHaveAttribute("data-state", "active");
    // E2E 数据默认保留：admin 可能已有历史组织，空态只在「无任何组织」时出现。
    // 断言刷新后仍停留在组织 Tab 且渲染出组织卡片或空态（二者取一）。
    await expect(async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      const tab = page.getByRole("tab", { name: /组织/ });
      await expect(tab).toHaveAttribute("data-state", "active", { timeout: 10_000 });
      const empty = page.getByText(/暂无组织|No organizations/);
      const card = page.getByRole("button", { name: /管理|Manage/ }).first();
      await expect(empty.or(card)).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 60_000 });
  } finally {
    await context.close();
  }
});

test("组织管理页：无激活组织时跳转设置-组织（空态或已有组织列表）", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/zh-CN/dashboard/organization/settings");
    await page.waitForURL(/\/zh-CN\/dashboard\/settings\/organizations/, { timeout: 30_000 });
    // E2E 数据默认保留：admin 可能已拥有历史组织，空态与列表二者取一
    await expect(async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      const empty = page.getByText(/暂无组织|No organizations/);
      const card = page.getByRole("button", { name: /管理|Manage/ }).first();
      await expect(empty.or(card)).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 60_000 });
  } finally {
    await context.close();
  }
});

test("邀请接受页：无效 invitationId 显示官方不可用状态", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/zh-CN/auth/accept-invitation?invitationId=00000000-0000-0000-0000-000000000000");
    await expect(page.getByText(/邀请不可用|Invitation unavailable/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(/无效|过期|invalid|expired/i).first()).toBeVisible();
  } finally {
    await context.close();
  }
});

test("API Keys 设置页：官方卡片与创建入口可见", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/zh-CN/dashboard/settings/api-keys");
    await expect(page.getByText("API Keys").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /创建 API Key|Create API Key/ }).first()).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await context.close();
  }
});

test("安全设置：两步验证卡片与危险操作区可见", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/zh-CN/dashboard/settings/security");
    await expect(page.getByText(/两步验证|Two-factor/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/危险操作区|Danger zone/).first()).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await context.close();
  }
});

test("魔法链接视图：官方表单可达且可返回密码登录", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/zh-CN/auth/magic-link`, { waitUntil: "domcontentloaded" });
    if (!emailReady) {
      // 能力门关闭：官方视图必须不渲染表单（fail-safe），不以环境缺失判红
      await expect(page.locator("#email")).toHaveCount(0, { timeout: 10_000 });
      return;
    }
    await expect(page.locator("#email")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /发送登录链接|Send magic link/i })).toBeVisible();

    // 返回密码登录（官方 MagicLinkButton 反向切换）
    await page
      .getByText(/密码|Password/)
      .first()
      .click();
    await page.waitForURL(/\/zh-CN\/auth\/sign-in/, { timeout: 15_000 });
    await expect(page.locator("#password")).toBeVisible({ timeout: 15_000 });
  } finally {
    await context.close();
  }
});

test("管理 API 文档：自托管 Scalar 脚本加载且非白屏", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await openWithSession(page, "/api/rpc/docs");
    await expect(page.locator('script[src="/vendor/scalar-api-reference.js"]')).toHaveCount(1);
    // 白屏判据：body 无可见文本（Scalar 渲染后包含标题/接口内容）
    await expect
      .poll(async () => (await page.locator("body").innerText()).trim().length, {
        timeout: 30_000,
      })
      .toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});
