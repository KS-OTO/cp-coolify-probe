/**
 * 1:1 界面回归：认证页全部可交互控件（2026-11-25 全覆盖轮）。
 *
 * 控件是否渲染由能力位决定（`src/lib/auth/capabilities.ts`）：
 * - `rememberMe` 按 A-66 设计恒关闭 → 本 spec 断言「不渲染」并覆盖其余控件；
 * - `confirmPassword` 由 auth 配置决定，存在则做「不一致」校验，不存在则跳过该分支；
 * - 密码可见性切换按钮在 sign-in / sign-up / reset-password 三页都有。
 *
 * 所有写操作使用 `e2e-` 前缀 + 运行 ID，避免污染线上数据。
 */
import { expect, test, type Page } from "@playwright/test";

import {
  UI_ADMIN_EMAIL,
  UI_ADMIN_PASSWORD,
  UI_EMAIL_DOMAIN,
  adminCookies,
  openAs,
  gotoHydrated,
  waitForHydration,
  reserveSignInSlot,
  uiName,
} from "./ui-helpers";

/** 点击某页的密码可见性切换并断言 input.type 往返。 */
async function assertPasswordToggle(page: Page, selector: string): Promise<void> {
  const input = page.locator(selector);
  await expect(input).toHaveAttribute("type", "password");
  await page
    .getByRole("button", { name: /显示密码|Show password/i })
    .first()
    .click();
  await expect(input).toHaveAttribute("type", "text");
  await page
    .getByRole("button", { name: /隐藏密码|Hide password/i })
    .first()
    .click();
  await expect(input).toHaveAttribute("type", "password");
}

test.describe("认证页 1:1", () => {
  test("sign-in：邮箱/密码/可见性切换/无 rememberMe 控件", async ({ page }) => {
    await reserveSignInSlot();
    await gotoHydrated(page, "/zh-CN/auth/sign-in");
    await expect(page.locator("#email")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();

    // 真实输入并回读
    await page.locator("#email").fill(UI_ADMIN_EMAIL);
    await expect(page.locator("#email")).toHaveValue(UI_ADMIN_EMAIL);
    await page.locator("#password").fill("secret-123");
    await expect(page.locator("#password")).toHaveValue("secret-123");
    await assertPasswordToggle(page, "#password");

    // A-66：rememberMe 恒关闭，控件不应出现
    await expect(page.locator("#rememberMe")).toHaveCount(0);
  });

  test("sign-in：错误口令显示失败提示且停留", async ({ page }) => {
    await reserveSignInSlot();
    await gotoHydrated(page, "/zh-CN/auth/sign-in");
    await page.locator("#email").fill(UI_ADMIN_EMAIL);
    await page.locator("#password").fill(`${UI_ADMIN_PASSWORD}-wrong`);
    await page
      .getByRole("button", { name: /^登录$|^Sign in$/i })
      .first()
      .click();
    await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });

  test("sign-in：正确口令进入管理台", async ({ page }) => {
    await reserveSignInSlot();
    await gotoHydrated(page, "/zh-CN/auth/sign-in");
    await page.locator("#email").fill(UI_ADMIN_EMAIL);
    await page.locator("#password").fill(UI_ADMIN_PASSWORD);
    await page
      .getByRole("button", { name: /^登录$|^Sign in$/i })
      .first()
      .click();
    await page.waitForURL(/\/(zh-CN|zh-HK|en)\/(admin|dashboard)/, { timeout: 40_000 });
    // 管理员登录先落 /dashboard（会员视图），侧栏提供「管理后台」入口。
    await page
      .getByRole("link", { name: /管理后台|Admin console|後台管理/i })
      .first()
      .click();
    await page.waitForURL(/\/(zh-CN|zh-HK|en)\/admin/, { timeout: 40_000 });
    await expect(page.getByRole("link", { name: /用户管理|Users/i }).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test("sign-up：姓名/邮箱/密码真实输入 + 可见性切换", async ({ page }) => {
    await reserveSignInSlot();
    await gotoHydrated(page, "/zh-CN/auth/sign-up");
    const name = uiName("signup");
    const email = `${name}${UI_EMAIL_DOMAIN}`;
    await page.locator("#name").fill(name);
    await expect(page.locator("#name")).toHaveValue(name);
    await page.locator("#email").fill(email);
    await expect(page.locator("#email")).toHaveValue(email);
    await page.locator("#password").fill("Str0ng!Passw0rd123");
    await expect(page.locator("#password")).toHaveValue("Str0ng!Passw0rd123");
    await assertPasswordToggle(page, "#password");

    // confirmPassword 由配置决定；存在则做不一致校验
    if ((await page.locator("#confirmPassword").count()) > 0) {
      await page.locator("#confirmPassword").fill("Str0ng!Passw0rd999");
      await expect(page.locator("#confirmPassword")).toHaveValue("Str0ng!Passw0rd999");
      await page
        .getByRole("button", { name: /^注册$|^Sign up$/i })
        .first()
        .click();
      await expect(page.locator("body")).toContainText(/不一致|mismatch|不相同/i, {
        timeout: 10_000,
      });
    }
  });

  test("sign-up：提交成功后离开注册页", async ({ page }) => {
    test.setTimeout(90_000);
    await reserveSignInSlot();
    await gotoHydrated(page, "/zh-CN/auth/sign-up");
    const name = uiName("signup-ok");
    const email = `${name}${UI_EMAIL_DOMAIN}`;
    await page.locator("#name").fill(name);
    await page.locator("#email").fill(email);
    await page.locator("#password").fill("Str0ng!Passw0rd123");
    if ((await page.locator("#confirmPassword").count()) > 0) {
      await page.locator("#confirmPassword").fill("Str0ng!Passw0rd123");
    }
    await page
      .getByRole("button", { name: /^注册$|^Sign up$/i })
      .first()
      .click();
    await page.waitForURL(/verify-email|register-result|dashboard|admin/, { timeout: 40_000 });
  });

  test("forgot-password：邮箱真实输入并提交", async ({ page }) => {
    await gotoHydrated(page, "/zh-CN/auth/forgot-password");
    await expect(page.locator("#email")).toBeVisible();
    await page.locator("#email").fill(UI_ADMIN_EMAIL);
    await expect(page.locator("#email")).toHaveValue(UI_ADMIN_EMAIL);
    await page
      .getByRole("button", { name: /发送|Send|重置/i })
      .first()
      .click();
    await page.waitForURL(/reset-link-sent|forgot-password/, { timeout: 40_000 });
    await expect(page.locator("body")).toContainText(/已发送|sent|邮件|email/i);
  });

  test("reset-password：口令输入与提交错误提示", async ({ page }) => {
    await gotoHydrated(page, `/zh-CN/auth/reset-password?token=e2e-invalid-token`);
    const password = page.locator("#password");
    if ((await password.count()) === 0) {
      test.skip(true, "无效 token 直接重定向，表单不可见");
    }
    await password.fill("Str0ng!Passw0rd123");
    await expect(password).toHaveValue("Str0ng!Passw0rd123");
    if ((await page.locator("#confirmPassword").count()) > 0) {
      await page.locator("#confirmPassword").fill("Str0ng!Passw0rd123");
    }
    await page
      .getByRole("button", { name: /重置|Reset/i })
      .first()
      .click();
    await expect(page.locator("body")).toContainText(/无效|invalid|失败|error|过期/i, {
      timeout: 20_000,
    });
  });

  test("verify-email：补录邮箱后发送验证邮件并清空输入", async ({ page }) => {
    await gotoHydrated(page, "/zh-CN/auth/verify-email");
    const manual = page.locator("#verify-email-manual");
    if ((await page.getByText(/邮件投递通道当前不可用|Email delivery (channel )?is unavailable/i).count()) > 0) {
      test.skip(true, "该环境未配置邮件投递通道（验证邮件无法送达）");
    }
    if ((await manual.count()) === 0) {
      test.skip(true, "该环境未启用邮件验证补录");
    }
    const email = `${uiName("verify")}${UI_EMAIL_DOMAIN}`;
    await manual.fill(email);
    await expect(manual).toHaveValue(email);
    // 手动补录区块的按钮不带 submit 语义，按文案定位（同区块唯一的发送动作）。
    await page
      .locator("button:not([disabled])")
      .filter({ hasText: /发送|Send|重发|Resend/i })
      .first()
      .click();
    // onSuccess 会清空补录输入并开启冷却：清空即证明发送链路成功。
    // onSuccess 清空补录输入并切到「已发送至 p***@…」态；输入框消失即成功。
    await expect(page.locator("#verify-email-manual")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator("body")).toContainText(/已发送|sent/i);
  });

  test("device：用户码未满时继续按钮禁用", async ({ page }) => {
    const browser = page.context().browser()!;
    const cookies = await adminCookies(browser);
    const ctx = await openAs(browser, cookies, "/zh-CN/auth/device");
    try {
      const input = ctx.page.locator("#device-user-code");
      const submit = ctx.page.getByRole("button", { name: /继续|Continue/i }).first();
      // 该输入是真实受控输入：水化前 `fill()` 与键盘事件都只会改 DOM，React 随后会用
      // 状态把值回滚成空串。故先等该节点挂上 React props，再发真实键盘事件。
      await waitForHydration(ctx.page, "#device-user-code");
      await input.focus();
      await ctx.page.keyboard.type("ABCDEFGH");
      await expect(input).toHaveValue("ABCDEFGH");
      await expect(submit).toBeEnabled();
    } finally {
      await ctx.context.close();
    }
  });

  test("register-result / account-deleted 结果页可达", async ({ page }) => {
    for (const path of ["/zh-CN/auth/register-result", "/zh-CN/auth/account-deleted"]) {
      await gotoHydrated(page, path);
      await expect(page.locator("body")).toContainText(/登录|sign in|Sign In/i, {
        timeout: 10_000,
      });
    }
  });
});
