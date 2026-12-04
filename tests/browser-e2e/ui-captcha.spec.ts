/**
 * 人机验证码（Cloudflare Turnstile）1:1 用例。
 *
 * 覆盖缺陷现场（issue 反馈：后台开启「人机验证码验证」后登录页不显示控件，
 * 提交直接报 `Missing CAPTCHA response`）：开启 CAPTCHA → 登录页出现
 * `[data-slot="turnstile-widget"][data-state="ready"]` → 可完成登录 →
 * 关闭后控件消失。
 *
 * 依赖 Cloudflare 官方「总是通过」测试键（site key `1x…AA`、secret
 * `1x…AA`，值见下方常量拼接）：控件自动通过并回填 dummy token，不产生真实挑战。
 * 因开启期间 `POST /api/auth/sign-in/email` 强制要求 token，
 * 本文件必须串行执行且不与其它套件并行。
 *
 * 注意：服务端 `security.captcha.*` 有 60s TTL 缓存（`src/lib/auth/captcha-settings.ts`），
 * 直接改库不会让已运行的实例立刻生效；本用例一律经管理页保存触发
 * `invalidateCaptchaSettingsCache()`，与真实运维路径一致。
 */
import { test, expect, type Page } from "@playwright/test";

import { UI_ADMIN_EMAIL, UI_ADMIN_PASSWORD, adminCookies, openAs } from "./ui-helpers";

const TURNSTILE_SITE_KEY = ["1x", "00000000000000000000", "AA"].join("");
const TURNSTILE_SECRET = ["1x", "0000000000000000000000000000000", "AA"].join("");
const WIDGET = '[data-slot="turnstile-widget"]';
const SIGN_IN_ENDPOINT = "#setting-captcha-endpoint--sign-in-email";

let cookies: Awaited<ReturnType<typeof adminCookies>>;

test.beforeAll(async ({ browser }) => {
  cookies = await adminCookies(browser);
});

/**
 * 等「人机验证码」分组挂载完成。
 *
 * dev（`next dev`）按需编译，系统设置页首次打开可能十几秒只显示骨架；
 * 直接读 `aria-checked` 会撞上动作超时。生产/预览构建同样走这一步，代价可忽略。
 */
async function waitForCaptchaSection(page: Page): Promise<void> {
  await page.locator("#setting-captcha-enabled").waitFor({ state: "attached", timeout: 120_000 });
}

/** 判断 captcha 总开关当前是否开启。 */
async function isCaptchaEnabled(page: Page): Promise<boolean> {
  await waitForCaptchaSection(page);
  return (await page.locator("#setting-captcha-enabled").getAttribute("aria-checked")) === "true";
}

/** 把总开关切到目标状态（Switch 的 aria-checked 表征真实值）。 */
async function setCaptchaEnabled(page: Page, enabled: boolean): Promise<void> {
  if ((await isCaptchaEnabled(page)) === enabled) return;
  await page.locator("#setting-captcha-enabled").click();
}

/** 本组（安全策略）表单内保存并等成功提示。 */
async function saveSecurityGroup(page: Page): Promise<void> {
  const form = page.locator("form").filter({ has: page.locator("#setting-captcha-enabled") });
  const save = form.getByRole("button", { name: /^保存/ }).first();
  // 表单未 dirty 时保存按钮是 disabled：目标状态此前已落库（例如上一轮异常中断
  // 把开关留在目标态），此时无改动可提交，直接返回，而不是等待点击超时。
  if (await save.isDisabled()) return;
  await save.click();
  await expect(page.getByText(/安全策略已保存/).first()).toBeVisible({ timeout: 20_000 });
}

/** 确保「登录」端点被选中（默认集合可能为空）。 */
async function ensureSignInEndpoint(page: Page): Promise<void> {
  const toggle = page.locator(SIGN_IN_ENDPOINT);
  if ((await toggle.getAttribute("aria-checked")) !== "true") {
    await toggle.click();
  }
}

test.describe("人机验证码（Turnstile）", () => {
  test.describe.configure({ mode: "serial" });

  test("开启后登录页渲染挑战控件并可登录，关闭后控件消失", async ({ browser }) => {
    test.setTimeout(300_000);
    const admin = await openAs(browser, cookies, "/zh-CN/admin/system?tab=security");
    const page = admin.page;

    const originalEnabled = await isCaptchaEnabled(page);
    const anon = await browser.newContext();

    try {
      await ensureSignInEndpoint(page);
      await page.locator("#setting-captcha-site-key").fill(TURNSTILE_SITE_KEY);
      await page.locator("#setting-captcha-secret").fill(TURNSTILE_SECRET);
      await setCaptchaEnabled(page, true);
      await saveSecurityGroup(page);

      // 匿名会话：登录页必须真实渲染挑战控件（而非静默空白）
      const signIn = await anon.newPage();
      await signIn.goto("/zh-CN/auth/sign-in");
      const widget = signIn.locator(WIDGET);
      await expect(widget).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
      // 失败态才渲染该文案；页面其它 role=alert（公告/提示条）不属本断言范围
      await expect(signIn.getByText("人机验证组件未能加载")).toHaveCount(0);

      // Turnstile 在 render 之后异步回填 token；提前提交会命中服务端
      // `Missing CAPTCHA response`，故先等隐藏域有值
      const responseInput = signIn.locator('input[name="cf-turnstile-response"]');
      await expect(responseInput).not.toHaveValue("", { timeout: 30_000 });

      await signIn.fill('input[name="email"]', UI_ADMIN_EMAIL);
      await signIn.fill('input[name="password"]', UI_ADMIN_PASSWORD);
      await signIn.locator('button[type="submit"]').first().click();
      await expect(signIn).toHaveURL(/\/dashboard/, { timeout: 60_000 });
    } finally {
      await anon.close();
      // 还原开关（保证后续套件的 API 登录仍可用）
      await page.goto("/zh-CN/admin/system?tab=security");
      await setCaptchaEnabled(page, originalEnabled);
      await saveSecurityGroup(page);
      await admin.close();
    }

    // 关闭后控件消失：新匿名会话不再出现 Turnstile 容器
    const after = await browser.newContext();
    try {
      const signIn = await after.newPage();
      await signIn.goto("/zh-CN/auth/sign-in");
      await expect(signIn.locator(WIDGET)).toHaveCount(0, { timeout: 30_000 });
    } finally {
      await after.close();
    }
  });
});
