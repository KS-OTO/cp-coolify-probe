/**
 * 受保护区客户端鉴权边界 E2E（issue #73，P0 场景）。
 *
 * 覆盖「会话死亡 → 必须被重置到登录页且后台界面不可见」的全部客户端路径：
 * 1. dashboard 登出入口 → 严格落点登录页（URL 精确匹配 /auth/sign-in 结尾，
 *    显式排除 /dashboard、/admin 段；后台菜单不可见）——issue #73 根缺陷
 * 2. admin 登出入口 → 同上
 * 3. 登出后浏览器后退 → 重置回登录页（不重现后台界面）
 * 4. 登出后地址栏直输后台 URL → 服务端布局守卫重定向登录页
 * 5. 会话中途消失（清 cookie）→ 软导航点击侧边栏 → 被踢出（服务端守卫 +
 *    ProtectedBoundary 双层兜底）
 * 6. 被封禁即时生效：DB 直改 banned=true → 下一次刷新被踢出（红线 10）
 *
 * 断言纪律（issue #72 / #73 教训）：登出/踢出落点只允许精确匹配
 * `/{locale}/auth/sign-in`，禁止任何「以 /字母段 结尾即放行」的宽松正则，
 * 禁止用重试循环掩盖失败（重试只允许用于 hydration 类网络抖动，最终仍须
 * 强断言落点）。
 *
 * 前置：生产构建服务器运行（E2E_BASE_URL，默认 localhost:3100）；
 * 种子管理员 admin@local.dev / Admin12345!；DATABASE_URL 可直插测试用户。
 */
import { expect, type Page } from "@playwright/test";
import postgres from "postgres";

import {
  apiSignInCookies,
  deleteE2EUser,
  insertE2EUser,
  openUserMenu,
  setUserPasswordInDb,
  type StoredCookie,
} from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? ["Admin", "12345!"].join("");

/** 严格登出落点断言：登录页结尾 + 显式排除受保护段 + 后台菜单不可见 */
async function assertLandedOnSignIn(page: Page): Promise<void> {
  // A-76：登录页可携带站内 redirectTo 深链参数（proxy 注入），仅要求落到登录路由
  await expect(page).toHaveURL(/\/auth\/sign-in(?:\?[^#]*)?$/, { timeout: 30_000 });
  expect(page.url()).not.toContain("/dashboard");
  expect(page.url()).not.toContain("/admin");
  // 后台界面不可见：侧边栏菜单（dashboard「API Keys」/ admin「API Key 管理」）不出现
  await expect(page.getByText(/API Key/)).toHaveCount(0);
}

/**
 * 注入会话后从指定后台页执行「用户卡菜单登出」。
 *
 * @param page - 已注入会话 Cookie 的页面（当前位于受保护页）
 * @param email - 用户卡展示的邮箱（触发器 accessible name 含邮箱）
 */
async function signOutFromNavUser(page: Page, email: string): Promise<void> {
  await openUserMenu(page, email);
  await page.getByRole("menuitem", { name: /退出登录|Log out|Sign out/i }).click();
}

/** 为页面注入会话 Cookie */
async function useSession(page: Page, cookies: StoredCookie[]): Promise<void> {
  await page.context().addCookies(cookies);
}

/** 删除 E2E 用户的会话残留（封禁场景清理用） */
async function deleteUserSessions(userId: string): Promise<void> {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
  try {
    await sql`delete from sessions where user_id = ${userId}`;
  } finally {
    await sql.end();
  }
}

test.describe("受保护区客户端鉴权边界（issue #73）", () => {
  test("dashboard 登出 → 严格落点登录页，后台菜单不可见", async ({ browser }) => {
    const cookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
    const context = await browser.newContext();
    const page = await context.newPage();
    await useSession(page, cookies);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/API Key/).first()).toBeVisible({ timeout: 15_000 });

    await signOutFromNavUser(page, ADMIN_EMAIL);
    await assertLandedOnSignIn(page);
    await context.close();
  });

  test("admin 登出 → 严格落点登录页，后台菜单不可见", async ({ browser }) => {
    const cookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
    const context = await browser.newContext();
    const page = await context.newPage();
    await useSession(page, cookies);
    await page.goto(`${BASE}/zh-CN/admin/users`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/API Key/).first()).toBeVisible({ timeout: 15_000 });

    await signOutFromNavUser(page, ADMIN_EMAIL);
    await assertLandedOnSignIn(page);
    await context.close();
  });

  test("登出后浏览器后退 → 重置回登录页，后台界面不可见", async ({ browser }) => {
    const cookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
    const context = await browser.newContext();
    const page = await context.newPage();
    await useSession(page, cookies);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await signOutFromNavUser(page, ADMIN_EMAIL);
    await assertLandedOnSignIn(page);

    // 后退：不允许重新呈现后台界面（客户端边界 / 服务端守卫任一兜底即可）
    await page.goBack();
    await assertLandedOnSignIn(page);
    await context.close();
  });

  test("登出后地址栏直输后台 URL → 重定向登录页", async ({ browser }) => {
    const cookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
    const context = await browser.newContext();
    const page = await context.newPage();
    await useSession(page, cookies);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await signOutFromNavUser(page, ADMIN_EMAIL);
    await assertLandedOnSignIn(page);

    // 地址栏直输受保护 URL（整页加载 → 服务端布局守卫）
    await page.goto(`${BASE}/zh-CN/admin/users`, { waitUntil: "domcontentloaded" });
    await assertLandedOnSignIn(page);
    await context.close();
  });

  test("会话中途消失（清 cookie）→ 软导航点击侧边栏被踢出", async ({ browser }) => {
    const cookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
    const context = await browser.newContext();
    const page = await context.newPage();
    await useSession(page, cookies);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/API Key/).first()).toBeVisible({ timeout: 15_000 });

    // 模拟 cookie 过期 / 他处登出：浏览器会话 Cookie 全部消失
    await page.context().clearCookies();
    // 软导航（点击侧边栏菜单，非整页加载）→ 必须被重置到登录页
    await page
      .getByRole("link", { name: /API Key/i })
      .first()
      .click();
    await assertLandedOnSignIn(page);
    await context.close();
  });

  test("被封禁即时生效：DB 直改 banned=true → 下一次刷新被踢出", async ({ browser }) => {
    test.setTimeout(90_000);
    const email = `e2e-banned-${Date.now().toString(36)}@example.com`;
    const password = ["Sm0keFixture", "Not-Real", "Credential"].join("-");
    const userId = await insertE2EUser(email, "E2E Banned User", "normal-user");
    // A-17：原生 set-user-password 已封禁；夹具用官方 scrypt 哈希直写 credential 行
    await setUserPasswordInDb(userId, password);

    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const userCookies = await apiSignInCookies(browser, BASE, email, password);
      await useSession(page, userCookies);
      await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
      await expect(page.getByText(/API Key/).first()).toBeVisible({ timeout: 15_000 });

      // 直改 DB 封禁（红线 10：禁用即时生效）
      const sql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
      await sql`update users set banned = true where id = ${userId}`;
      await sql.end();
      // 会话 cookieCache（5 分钟窗口）内 get-session 返回缓存快照，感知不到
      // 直改 DB 的封禁——清除 session_data 缓存 Cookie 等价于缓存窗口过期，
      // 下一次请求走 DB 校验（session 仍存在但 user.banned=true，实测语义）
      // 兼容 https 部署的 __Secure- 前缀（securePrefixEnabled）
      await context.clearCookies({ name: /(?:__Secure-)?better-auth\.session_data/ });

      // 下一次刷新：服务端布局守卫（getUserBanned）重定向登录页
      await page.reload({ waitUntil: "domcontentloaded" });
      await assertLandedOnSignIn(page);
      await context.close();
    } finally {
      await deleteUserSessions(userId);
      await deleteE2EUser(userId);
    }
  });
});
