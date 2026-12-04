/**
 * 浏览器控制台守卫（RED-6 / T-7）。
 *
 * 用户故事：作为测试经理，我希望遍历核心路由断言浏览器控制台零 script 告警、
 * 零 hydration 错误、零 RSC payload 拉取失败，以便浏览器侧缺陷不再漏网
 * （v2.1.1：hydration mismatch ×6、script tag 告警 ×10、RSC 失败 ×2 已全部修复）。
 *
 * 前置条件：dev 服务器运行中（bun run dev）；管理员账号存在
 * （admin@local.dev / Admin12345!，由 seed 脚本创建）。
 */
import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

import { test } from "./pw-test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
type StoredCookie = Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>["cookies"][number];

let adminCookies: StoredCookie[] = [];

/** 需要守卫的核心路由（登录态） */
const GUARDED_PATHS = [
  "/zh-CN/admin",
  "/zh-CN/admin/users",
  "/zh-CN/admin/api-keys",
  "/zh-CN/admin/system",
  "/zh-CN/admin/notifications",
  "/zh-CN/admin/status",
  "/zh-CN/dashboard/api-keys",
  "/zh-CN/dashboard/settings/preferences",
];

/** 公共路由（无需登录）——QA 审查：补 announcements（script-tag 告警曾从此漏网） */
const PUBLIC_PATHS = [
  "/zh-CN",
  "/zh-CN/auth/sign-in",
  "/en",
  "/zh-CN/announcements",
  "/en/announcements",
  "/zh-CN/announcements/MJG9T9RtNMBpyUvWVsiD6",
];

/** 通过 API 登录获取 cookie（避免 UI 表单依赖） */
async function loginAndGetCookies(request: import("@playwright/test").APIRequestContext) {
  const res = await request.post("/api/auth/sign-in/email", {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    headers: { origin: new URL(BASE).origin },
    timeout: 30_000,
  });
  expect([200, 302, 303], `登录失败: ${res.status()}`).toContain(res.status());
  const { cookies } = await request.storageState();
  expect(cookies.length).toBeGreaterThan(0);
  return cookies;
}

/** 附加守卫监听器：收集 console 错误/告警、pageerror、requestfailed */
function attachGuards(page: Page, state: { issues: string[] }) {
  page.on("console", (msg) => {
    const text = msg.text();
    if (text.includes("Encountered a script tag")) {
      state.issues.push(`[script-tag] ${text}`);
    }
  });
  page.on("pageerror", (err) => {
    if (err.message.includes("Hydration failed")) {
      state.issues.push(`[hydration] ${err.message.slice(0, 200)}`);
    }
  });
  page.on("requestfailed", (request: Request) => {
    const url = request.url();
    const errorText = request.failure()?.errorText ?? "";
    // Next.js 客户端导航会主动取消已过期的 RSC 预取；只有非取消错误才是缺陷。
    if (url.includes("_rsc=") && !/ERR_ABORTED|NS_BINDING_ABORTED/i.test(errorText)) {
      state.issues.push(`[rsc-failed] ${errorText || "unknown"} ${url}`);
    }
  });
}
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  try {
    adminCookies = await loginAndGetCookies(context.request);
  } finally {
    await context.close();
  }
});

test.describe("浏览器控制台守卫（零告警）", () => {
  test("公共路由零 script 告警 / 零 hydration 错误", async ({ page }) => {
    test.setTimeout(90_000);
    const state: { issues: string[] } = { issues: [] };
    attachGuards(page, state);

    for (const path of PUBLIC_PATHS) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      // networkidle 只是“无请求 500ms”，公告页长连接会把它拖到超时；
      // 给单页 8s 上限后继续，仍然覆盖 RSC/水合告警。
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
      await page.waitForTimeout(800);
    }

    expect(state.issues, `控制台守卫失败: ${state.issues.join("\n")}`).toEqual([]);
  });

  test("登录后核心路由零告警（含软导航）", async ({ browser, baseURL }) => {
    // dev 冷编译：8 个路由首次访问各需 20-30s，总预算放宽
    test.setTimeout(420_000);
    const context = await browser.newContext();
    await context.addCookies(adminCookies);

    const page = await context.newPage();
    const state: { issues: string[] } = { issues: [] };
    attachGuards(page, state);

    for (const path of GUARDED_PATHS) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(600);
    }

    // 软导航复测：从 admin 工作台点击"用户管理"菜单
    await page.goto(`${baseURL}/zh-CN/admin`, { waitUntil: "domcontentloaded" });
    await page
      .getByRole("link", { name: /用户管理/ })
      .first()
      .click()
      .catch(() => {});
    await page.waitForTimeout(1500);

    expect(state.issues, `控制台守卫失败: ${state.issues.join("\n")}`).toEqual([]);
    await context.close();
  });

  test("主题切换无 hydration 错误且持久化", async ({ browser, baseURL }) => {
    const context = await browser.newContext();
    await context.addCookies(adminCookies);

    const page = await context.newPage();
    const state: { issues: string[] } = { issues: [] };
    attachGuards(page, state);

    // A-82 后主题入口在设置 → 账户 → 外观（官方 theme 插件 accountCard，RadioGroup）；
    // 用户菜单的 ThemeToggle 仍可存在，但选择器以稳定可见的 RadioGroup 为准。
    await page.goto(`${baseURL}/zh-CN/dashboard/settings/account`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /个人资料|Profile/ }).first()).toBeVisible({
      timeout: 30_000,
    });
    await page
      .getByRole("radio", { name: /深色|Dark/ })
      .first()
      .click({ timeout: 10_000 });
    await page.waitForTimeout(500);

    const stored = await page.evaluate(() => localStorage.getItem("theme"));
    expect(stored).toBe("dark");
    expect(state.issues, `主题切换守卫失败: ${state.issues.join("\n")}`).toEqual([]);
    await context.close();
  });
});
