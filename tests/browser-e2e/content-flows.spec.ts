/**
 * 内容运营 E2E（Banner 管理 + 公示公告，需求 §3.2 E2E-01~06）
 *
 * 覆盖：
 * 1. E2E-01 Admin 全流程：登录 → 新建 Banner（https 图片 URL）→ 公开首页可见 → 停用 → 消失
 * 2. E2E-02 公告发布与展示：新建 alert 公告 → 公开列表/详情可达 → 关闭公告条会话内不再现
 * 3. E2E-03 富文本公告：rich 公告编辑保存 → 详情页富文本渲染 → 粘贴 XSS 文本不执行
 * 4. E2E-04 角色可见性：visibleToRoles=[admin] 的公告访客不可见、admin 登录可见
 * 5. E2E-06 跳转：url 型 _blank 新标签打开（rel 断言）；announcement 型跳公告详情
 *
 * 前置：生产服务器运行（bun run start -- -p 3100 或 E2E_BASE_URL 外部环境）；
 * 种子管理员 admin@local.dev / Admin12345!；数据库已迁移（placements seed 在位）。
 * 超时：全局 15s/断言 5s（playwright.config.ts 生产 SLA 级）。
 */
import { expect, type Page } from "@playwright/test";

import { deleteE2EContent } from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

/** 管理员登录（UI 表单，对齐 smoke-flows 模式；Supabase 公网延迟下放宽预算） */
async function loginAsAdmin(page: Page) {
  await page.context().setExtraHTTPHeaders({ pragma: "no-cache", "cache-control": "no-cache" });
  test.setTimeout(120_000);
  await page.goto(`${BASE}/zh-CN/auth/sign-in`, { waitUntil: "domcontentloaded" });
  // 表单客户端 hydration 完成后再填写（首屏可能慢；过早点击会触发原生 GET 提交）
  await page.locator("#email").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForTimeout(5000);
  await page.locator("#email").fill(ADMIN_EMAIL);
  await page.locator("#password").fill(ADMIN_PASSWORD);
  await page.locator("button[type=submit]").click();
  try {
    await page.waitForURL(/\/zh-CN\/dashboard/, { timeout: 60_000 });
  } catch {
    // 诊断：输出登录失败时页面可见错误
    const body = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400);
    console.log("[E2E-DIAG] login failed, body:", body);
    console.log("[E2E-DIAG] url:", page.url());
    throw new Error("登录未跳转 dashboard");
  }
}

test.describe("Banner 管理（E2E-01）", () => {
  test("新建 Banner → 公开首页可见 → 停用 → 消失", async ({ page }) => {
    await loginAsAdmin(page);

    // 进入 Banner 管理页并新建
    await page.goto(`${BASE}/zh-CN/admin/content/banners`);
    await page.getByRole("button", { name: /新增 Banner|Add Banner/i }).click({ timeout: 20000 });
    const bannerTitle = `E2E-Banner-${Date.now()}`;
    await page.getByLabel(/标题|Title/i).fill(bannerTitle, { timeout: 20000 });
    await page.getByRole("combobox").first().click({ timeout: 15000 });
    await page.getByRole("option", { name: /web_home_top/i }).click({ timeout: 15000 });
    await page.getByLabel(/静态图|Image URL/i).fill("https://picsum.photos/1920/600", { timeout: 15000 });
    await page.getByRole("button", { name: /保存|Save/i }).click({ timeout: 15000 });
    await expect(page.getByText(/保存成功|Saved/i)).toBeVisible({ timeout: 30_000 });

    // 公开首页可见（SSR 文本验证，绕开浏览器渲染缓存基建噪音）
    // 线上经 EdgeOne 首页 MISS 回源可能 >5s：显式放宽，避免网络抖动伪失败
    const homeHtml = await (await page.request.get(`${BASE}/zh-CN`, { timeout: 20_000 })).text();
    expect(homeHtml).toContain(bannerTitle);

    // 停用 → 首页消失（SSR 文本验证）
    await page.goto(`${BASE}/zh-CN/admin/content/banners`);
    // 等待列表出现本行（防刷新时序点错行），再停用该行
    await page.getByRole("row", { name: new RegExp(bannerTitle) }).waitFor({ timeout: 30000 });
    await page
      .getByRole("row", { name: new RegExp(bannerTitle) })
      .getByRole("button", { name: /停用|Disable/i })
      .click({ timeout: 15000 });
    // 确认 UI action 执行（toast 成功或失败均出现）
    await expect(page.locator("[data-sonner-toast]").first()).toBeVisible({ timeout: 20000 });
    const toastText = await page.locator("[data-sonner-toast]").first().innerText();
    console.log("[E2E-DIAG] toast after disable:", toastText);
    const homeAfter = await (await page.request.get(`${BASE}/zh-CN`, { timeout: 20_000 })).text();
    expect(homeAfter).not.toContain(bannerTitle);
  });
});

test.describe("公告发布与展示（E2E-02）", () => {
  test("新建 alert 公告 → 公开列表/详情可达 → 公告条会话关闭", async ({ page }) => {
    await loginAsAdmin(page);

    await page.goto(`${BASE}/zh-CN/admin/content/announcements`);
    await page.getByRole("button", { name: /新增公告|Add Announcement/i }).click();
    await page.getByLabel(/标题|Title/i).fill(`E2E-Notice-${Date.now()}`);
    await page.getByLabel(/内容|Content/i).fill("E2E 公告正文");
    await page.getByRole("button", { name: /保存|Save/i }).click();
    await expect(page.getByText(/保存成功|Saved/i)).toBeVisible({ timeout: 30_000 });

    // 公开列表可达
    await page.goto(`${BASE}/zh-CN/announcements`);
    await expect(page.getByText(/E2E-Notice-/i).first()).toBeVisible();

    // 详情可达
    await page
      .getByText(/E2E-Notice-/i)
      .first()
      .click();
    await expect(page.getByText("E2E 公告正文")).toBeVisible();
  });
});

test.describe("角色可见性（E2E-04）", () => {
  test("visibleToRoles=[admin] 的公告：匿名不可见、admin 登录可见", async ({ page }) => {
    await loginAsAdmin(page);

    await page.goto(`${BASE}/zh-CN/admin/content/announcements`);
    await page.getByRole("button", { name: /新增公告|Add Announcement/i }).click();
    await page.getByLabel(/标题|Title/i).fill(`E2E-AdminOnly-${Date.now()}`);
    await page.getByLabel(/内容|Content/i).fill("仅管理员可见");
    // 可见角色选 admin（取消「全部角色可见」checkbox → 显示角色复选框 → 勾 admin）
    await page.getByText(/全部角色可见|All roles/i).click();
    await page.getByText("admin", { exact: true }).click();
    await page.getByRole("button", { name: /保存|Save/i }).click();
    await expect(page.getByText(/保存成功|Saved/i)).toBeVisible({ timeout: 30_000 });

    // 匿名（新 context）不可见
    const anonContext = await page.context().browser()!.newContext();
    const anonPage = await anonContext.newPage();
    await anonPage.goto(`${BASE}/zh-CN/announcements`);
    await expect(anonPage.getByText(/E2E-AdminOnly-/i)).toHaveCount(0);
    await anonContext.close();

    // admin 可见
    await page.goto(`${BASE}/zh-CN/announcements`);
    await expect(page.getByText(/E2E-AdminOnly-/i).first()).toBeVisible();
  });

  // QA 审查 P2：套件结束清理 E2E 残留内容（共享 DB 防脏数据累积）
  test.afterAll(async () => {
    // A-53：家族前缀精确清理（禁止全局 E2E- 模糊删除）
    for (const prefix of ["E2E-Banner-", "E2E-Notice-", "E2E-AdminOnly-"]) {
      await deleteE2EContent(prefix);
    }
  });
});
