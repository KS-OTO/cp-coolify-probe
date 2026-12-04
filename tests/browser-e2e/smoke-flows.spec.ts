/**
 * 交互冒烟测试（用户故事级 E2E）
 *
 * 覆盖 v2.1.1 修复后仍必须工作的核心用户流：
 * 1. 未登录访问受保护页 → 重定向登录
 * 2. UI 表单登录 → 进入 dashboard
 * 3. 语言切换（zh-CN → en）
 * 4. Admin 工作台真实统计渲染
 * 5. 用户列表搜索 + 重置密码弹窗（一次性密码展示，无明文输入框）
 * 6. 组织创建 → 列表出现 → 删除
 * 7. 角色创建 → 删除
 * 8. 个人设置更新（昵称）
 * 9. 登出 → 回登录页
 * 10. 新注册用户访问 /admin → 403 落点（forbidden 页）
 * 11. 移动端视口渲染（375px）
 *
 * 前置：dev 服务器运行（localhost:3000）；种子管理员 admin@local.dev / Admin12345!
 * 注意：默认语言可能为 en（intlayer 协商），断言统一中英文兼容。
 * 超时：全局 30s/断言 10s（生产 SLA 级）；dev 冷编译由 warmUpRoutes 预热吸收。
 */
import { expect } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import postgres from "postgres";

import {
  apiSignInCookies,
  clickUntilVisible,
  deleteE2EUser,
  insertE2EUser,
  openUserMenu,
  setUserPasswordInDb,
} from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";
type StoredCookie = Awaited<ReturnType<BrowserContext["storageState"]>>["cookies"][number];

let adminCookies: StoredCookie[] = [];

/**
 * 预热路由（真实浏览器访问，串行节流）：触发 SSR + 客户端 chunk 编译。
 *
 * dev 下两个慢源：① 客户端 bundle 按需编译（每新页面 5-10s，request 级预热
 * 不触发）；② 远程 Supabase 公网延迟 + 连接池 max=10——并发访问会打满连接
 * 池导致 CONNECT_TIMEOUT。故预热串行 + 页间 1.5s 节流，避免连接风暴。
 */
async function warmUpRoutes(browser: Browser, paths: string[]) {
  const context = await browser.newContext();
  const page = await context.newPage();
  for (const path of paths) {
    try {
      const t0 = Date.now();
      await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
      console.log(`[warmup] ${path} ${Date.now() - t0}ms`);
    } catch (error) {
      console.log(`[warmup] ${path} FAILED: ${String(error).slice(0, 120)}`);
    }
    await page.waitForTimeout(1500); // 节流：避免并发连接打满远程池
  }
  await context.close();
}
/** 套件级登录一次（经共享限流闸门，与 auth-boundary 套件共用 3 次/10s 配额）。 */
function authenticateAdmin(browser: Browser): Promise<StoredCookie[]> {
  return apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
}

/** 为当前浏览器上下文注入已验证的管理员会话。 */
async function useAdminSession(page: Page): Promise<void> {
  await page.context().addCookies(adminCookies);
}

/** 使用套件级管理员会话调用 Better Auth admin API。 */
test.beforeAll(async ({ browser }) => {
  // 预热是编译成本而非生产 SLA：hook 单独预算，不污染用例超时
  test.setTimeout(900_000);
  await warmUpRoutes(browser, [
    "/zh-CN/auth/sign-in",
    "/zh-CN/dashboard",
    "/zh-CN/admin",
    "/zh-CN/admin/users",
    "/zh-CN/admin/organizations",
    "/zh-CN/admin/roles",
    "/zh-CN/dashboard/settings/account",
    "/zh-CN/dashboard/settings/security",
    "/zh-CN/dashboard/settings/preferences",
    "/zh-CN/dashboard/api-keys",
    "/zh-CN/auth/sign-up",
    "/en",
  ]);
  adminCookies = await authenticateAdmin(browser);
});

/** 登录辅助：UI 表单提交（稳定定位器：按 input id） */
async function loginViaUi(page: Page) {
  // 官方 SignIn 表单 JS 提交就绪前点击会触发原生 GET 提交（密码进 URL）——
  // 检测导航结果并重载重试（hydration 时序/网络慢）
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto(`${BASE}/zh-CN/auth/sign-in`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await page.locator("#email").fill(ADMIN_EMAIL);
    await page.locator("#password").fill(ADMIN_PASSWORD);
    // waitForURL 只监听调用后的导航：先注册再触发
    const nav = page.waitForURL(/\/[a-zA-Z-]+\/dashboard/, { timeout: 45_000 });
    await page.getByRole("button", { name: /Sign in|登录|登入/i }).click();
    try {
      await nav;
      // 等待用户菜单出现（会话加载完成）
      await expect(page.locator("header button").first()).toBeVisible({ timeout: 10_000 });
      return;
    } catch {
      // 原生 GET 提交（URL 带 query）或网络超时——重载重试
      const gotQuery = /[?&](email|password)=/.test(page.url());
      if (!gotQuery) await page.waitForTimeout(3_000);
    }
  }
  throw new Error(`UI 登录失败（3 次尝试后仍无法进入 dashboard）: ${page.url()}`);
}

/** 收集页面错误（hydration/脚本异常） */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

/**
 * 取当前会话管理员显示名（seed 名随环境不同：本地=张三管理员 / 线上=Admin）。
 * 线上经 EdgeOne 回源偶发 >5s：显式 20s 超时 + 失败回退，避免网络抖动伪失败。
 *
 * @param page - 已注入会话的页面对象
 * @returns 管理员显示名（获取失败回退 "Admin"）
 */
async function fetchAdminName(page: Page): Promise<string> {
  try {
    const res = await page.request.get(`${BASE}/api/auth/get-session`, { timeout: 20_000 });
    const session = (await res.json()) as { user?: { name?: string } } | null;
    return session?.user?.name ?? "Admin";
  } catch {
    return "Admin";
  }
}

test.describe("交互冒烟（用户故事级）", () => {
  test("未登录访问 dashboard → 重定向登录页", async ({ page }) => {
    const nav = page.waitForURL(/\/[a-zA-Z-]+\/auth\/sign-in/, { timeout: 30_000 });
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await nav;
  });

  test("UI 表单登录 → dashboard 显示用户菜单与侧边栏", async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginViaUi(page);
    const adminName = await fetchAdminName(page);
    await expect(page.getByText(adminName).first()).toBeVisible({ timeout: 15_000 });
    // 侧边栏菜单（语言中立：API Keys 两语言同形）
    await expect(page.getByText("API Keys").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("语言切换 zh-CN → en（URL 前缀与界面同步）", async ({ page }) => {
    await useAdminSession(page);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    // 2026-08 体验审查：语言入口收敛在用户按钮菜单（NavUser 用户卡 →
    // 「切换语言」子菜单 → English）；公开页才用 PublicHeader 语言按钮
    const nav = page.waitForURL(/\/en\/dashboard/, { timeout: 30_000 });
    await openUserMenu(page, ADMIN_EMAIL);
    await page.getByRole("menuitem", { name: /切换语言|Switch language/i }).click();
    await page.getByRole("menuitem", { name: "English", exact: true }).click();
    await nav;
    await expect(page.getByText("Dashboard").first()).toBeVisible({ timeout: 15_000 });
  });

  test("Admin 工作台渲染真实统计卡（非 mock 假数据）", async ({ page }) => {
    await useAdminSession(page);
    await page.goto(`${BASE}/zh-CN/admin`, { waitUntil: "domcontentloaded" });
    // 等待统计 action 返回
    await expect(page.getByText(/用户总数|Total Users/).first()).toBeVisible({ timeout: 20_000 });
    const statsText = await page.locator('div[data-slot="card"]').first().innerText();
    // 1,280 为旧 mock 值，已移除
    expect(statsText).not.toContain("1,280");
  });

  test("用户列表搜索 + 重置密码弹窗（一次性密码，无明文输入框）", async ({ page }) => {
    const email = `e2e-reset-${Date.now().toString(36)}@example.com`;
    const password = ["Sm0keFixture", "Not-Real", "Credential"].join("-");
    // A-17：create-user / set-user-password 端点均已封禁——直插用户 + 官方哈希写凭证
    const userId = await insertE2EUser(email, "E2E Reset Target", "normal-user");
    await setUserPasswordInDb(userId, password);

    try {
      await useAdminSession(page);
      await page.goto(`${BASE}/zh-CN/admin/users`, { waitUntil: "domcontentloaded" });
      const searchInput = page.getByPlaceholder(/用户名 \/ 邮箱|Email/).first();
      await searchInput.fill(email);
      await page.keyboard.press("Enter");
      const row = page.getByRole("row", { name: new RegExp(email, "i") });
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.getByRole("button", { name: /重置密码|Reset password/i }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      expect(await dialog.locator('input[type="password"]').count()).toBe(0);
      await dialog.getByRole("button", { name: /重置密码|Reset password/i }).click();
      await expect(dialog.getByText(/一次性新密码|One-time password/i)).toBeVisible({
        timeout: 15_000,
      });
      await expect(dialog.locator("code").first()).toBeVisible();
      const passwordText = await dialog.locator("code").first().innerText();
      expect(passwordText.length).toBeGreaterThanOrEqual(8);
      await dialog.getByRole("button", { name: /Cancel|取消/ }).click();
      await row.getByRole("button", { name: /重置密码|Reset password/i }).click();
      await expect(page.getByRole("dialog").locator("code")).toHaveCount(0);
    } finally {
      // remove-user 端点已封禁——DB 级联清理
      await deleteE2EUser(userId);
    }
  });

  test("组织创建 → 列表出现 → 删除", async ({ page }) => {
    await useAdminSession(page);
    const orgName = `e2e-smoke-org-${Date.now().toString(36)}`;
    await page.goto(`${BASE}/zh-CN/admin/organizations`, { waitUntil: "domcontentloaded" });
    await clickUntilVisible(
      page.getByRole("button", { name: /New Organization|新增组织/i }).first(),
      page.getByRole("dialog"),
    );
    await page.getByLabel(/Name|名称/i).fill(orgName);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Save|保存|儲存/i })
      .click();
    await expect(page.getByText(orgName).first()).toBeVisible({ timeout: 20_000 });
    // 行内删除 + AlertDialog 确认
    const row = page.locator("tr", { hasText: orgName });
    await row.getByRole("button").last().click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: /删除|Delete/ })
      .click();
    await expect(page.getByText(orgName)).toHaveCount(0, { timeout: 20_000 });
  });

  test("角色创建 → 删除", async ({ page }) => {
    await useAdminSession(page);
    const roleName = `e2e-smoke-role-${Date.now().toString(36)}`;
    await page.goto(`${BASE}/zh-CN/admin/roles`, { waitUntil: "domcontentloaded" });
    await clickUntilVisible(page.getByRole("button", { name: /New Role|新增角色/i }).first(), page.getByRole("dialog"));
    await page.getByLabel(/Name|名称/i).fill(roleName);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Save|保存|儲存/i })
      .click();
    await expect(page.getByText(roleName).first()).toBeVisible({ timeout: 20_000 });
    const row = page.locator("tr", { hasText: roleName });
    await row.getByRole("button").last().click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: /删除|Delete/ })
      .click();
    await expect(page.getByText(roleName)).toHaveCount(0, { timeout: 20_000 });
  });

  test("个人设置更新昵称（官方 UserProfile）", async ({ page }) => {
    test.setTimeout(120_000);
    await useAdminSession(page);
    // 原昵称动态获取（环境间 seed 名不同），避免硬编码断言与还原错位
    const originalName = await fetchAdminName(page);
    const suffix = Date.now().toString(36).slice(-4);
    const newName = `${originalName}-${suffix}`;

    try {
      // hydration 竞态：fill 未生效（React 未接管 input）时重载重试
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await page.goto(`${BASE}/zh-CN/dashboard/settings/account`, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForTimeout(1500);
        await page
          .locator("#name")
          .fill(newName)
          .catch(() => {});
        await page
          .getByRole("button", { name: /保存|Save/ })
          .first()
          .click({ timeout: 10_000 })
          .catch(() => {});
        try {
          await expect(page.locator("#name")).toHaveValue(newName, { timeout: 20_000 });
          // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- 本地 E2E，newName 由测试输入
          await expect(page.getByRole("button", { name: new RegExp(newName, "i") }).last()).toBeVisible({
            timeout: 20_000,
          });
          return;
        } catch {
          // 保存未生效——重试
        }
      }
      throw new Error(`昵称更新失败（3 次尝试后 #name 仍未更新）`);
    } finally {
      const restored = await page.request.post(`${BASE}/api/auth/update-user`, {
        data: { name: originalName },
        headers: { origin: new URL(BASE).origin },
      });
      expect(restored.ok(), `原管理员昵称还原失败: ${restored.status()}`).toBe(true);
    }
  });

  test("登出 → 回登录页", async ({ browser, page }) => {
    test.setTimeout(180_000);
    const isolatedAdminCookies = await authenticateAdmin(browser);
    await page.context().addCookies(isolatedAdminCookies);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await openUserMenu(page, ADMIN_EMAIL);
    await page.getByRole("menuitem", { name: /退出登录|Log out|Sign out/i }).click();
    // issue #73：严格落点断言——仅接受 /auth/sign-in 结尾的 URL，显式排除
    // 受保护段；不再使用「任意 /字母段 结尾即放行」的宽松正则（用户停留在
    // 故障后台时该正则恒命中，绿灯假象），也不再用重试循环掩盖登出失败
    await expect(page).toHaveURL(/\/auth\/sign-in\/?$/, { timeout: 30_000 });
    expect(page.url()).not.toContain("/dashboard");
    expect(page.url()).not.toContain("/admin");
    // 后台界面不可见（语言中立：dashboard 侧边栏「API Keys」两语言同形）
    await expect(page.getByText("API Keys")).toHaveCount(0);
  });

  test("普通用户访问 /admin → forbidden 403 落点", async ({ browser, page }) => {
    const email = `e2e-forbidden-${Date.now().toString(36)}@example.com`;
    const password = ["Sm0keFixture", "Not-Real", "Credential"].join("-");
    // A-17：create-user / set-user-password 端点均已封禁——直插用户 + 官方哈希写凭证
    const userId = await insertE2EUser(email, "E2E Forbidden User", "normal-user");
    await setUserPasswordInDb(userId, password);
    try {
      // 经共享限流闸门登录（better-auth /sign-in* 内置 3 次/10s 特殊规则，
      // 与其他用例的登录共用滚动配额——直连请求会撞 429）
      const cookies = await apiSignInCookies(browser, BASE, email, password);
      await page.context().addCookies(cookies);
      await page.goto(`${BASE}/zh-CN/admin`, { waitUntil: "domcontentloaded" });
      // QA 审查 P1：authInterrupts 渲染 403 页但 URL 保持原路径——
      // 断言 403 内容（此前 redirect 到无路由路径实际 404）
      await expect(page.getByText(/没有访问权限|No Access/i).first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText(/找不到这个页面|can't be found/i)).toHaveCount(0);
    } finally {
      // remove-user 端点同样封禁——DB 级联清理
      await deleteE2EUser(userId);
    }
  });

  test("移动端视口（375px）dashboard 渲染无页面错误", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    await context.addCookies(adminCookies);
    const page = await context.newPage();
    const errors = collectPageErrors(page);
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("管理后台 email 菜单可达且页面渲染（PM 重构后）", async ({ browser }) => {
    const context = await browser.newContext();
    await context.addCookies(adminCookies);
    const page = await context.newPage();
    const errors = collectPageErrors(page);
    await page.goto(`${BASE}/zh-CN/admin/email`, { waitUntil: "domcontentloaded" });
    // 四块 Tabs 分区（语言中立：SMTP 服务 / 模板目录 / 投递日志中文英文标签）
    await expect(page.getByText(/SMTP|服务|Service/i).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/模板|Template/i).first()).toBeVisible();
    await expect(page.getByText(/日志|Log/i).first()).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  });

  test("公告新增弹窗：结束时间默认未来 14 天 00:00 且 min 禁选过去", async ({ browser }) => {
    // 首次冷启动弹窗渲染可能慢于 30s 默认（全量并发时）
    test.setTimeout(90_000);
    const context = await browser.newContext();
    await context.addCookies(adminCookies);
    const page = await context.newPage();
    const errors = collectPageErrors(page);
    await page.goto(`${BASE}/zh-CN/admin/content/announcements`, { waitUntil: "domcontentloaded" });
    // 公告页未预热：hydration 未完成时点击无效——重试点击直到弹窗出现
    await clickUntilVisible(
      page.getByRole("button", { name: /新增公告|Add Announcement/i }),
      page.locator("#announcement-ends"),
    );
    const endsInput = page.locator("#announcement-ends");
    await expect(endsInput).toBeVisible({ timeout: 30_000 });
    const value = await endsInput.inputValue();
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
    const min = await endsInput.getAttribute("min");
    expect(min).toBeTruthy();
    // 未来 14 天（与今天差值 13-15 天）
    const diffDays = Math.round((new Date(value).getTime() - Date.now()) / 86_400_000);
    expect(diffDays).toBeGreaterThanOrEqual(13);
    expect(diffDays).toBeLessThanOrEqual(15);
    expect(errors).toEqual([]);
    await context.close();
  });

  test("邮件管理：真实发送测试邮件被 SMTP 接受（密码已重录）", async ({ browser }) => {
    // 用例依赖 DB 已配置邮件提供方 + 真实 SMTP 服务（CI Secrets 注入）；
    // 本地一次性 E2E 库无 email_providers 记录，「发送测试邮件」按钮不渲染——
    // 无配置时跳过（环境缺前置而非回归；CI 有配置仍全量执行）
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
    let providerCount = 0;
    try {
      // 只看**启用中**的提供方：停用行（E2E 残留）同样走能力门关闭分支
      const rows = await sql`select count(*)::int as n from email_providers where enabled`;
      providerCount = rows[0]?.n ?? 0;
    } finally {
      await sql.end();
    }
    test.skip(providerCount === 0, "本地 E2E 库未配置邮件提供方（需真实 SMTP），跳过");

    test.setTimeout(90_000);
    const context = await browser.newContext();
    await context.addCookies(adminCookies);
    const page = await context.newPage();
    const errors = collectPageErrors(page);
    await page.goto(`${BASE}/zh-CN/admin/email`, { waitUntil: "domcontentloaded" });
    // 活动服务卡内的「发送测试邮件」按钮（首次点击可能遇 hydration——重试到成功 toast）
    const sendBtn = page.getByRole("button", { name: /发送测试邮件|Send Test/i }).first();
    await expect(sendBtn).toBeVisible({ timeout: 30_000 });
    await clickUntilVisible(sendBtn, page.getByText(/测试邮件已被 SMTP 接受|accepted the test email/i));
    expect(errors).toEqual([]);
    await context.close();
  });
});
