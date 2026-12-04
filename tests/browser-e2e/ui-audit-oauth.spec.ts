/**
 * 1:1 界面回归：审计登录日志筛选 + OAuth 提供方列表/向导（2026-11-25 全覆盖轮）。
 *
 * 覆盖点：
 * - `/admin/audit/login-log`：按用户标识筛选后页面仍可用（表格或空态，不落错误态）；
 * - `/admin/oauth-providers`：列表渲染 + 「新增」打开向导弹窗、可正常关闭。
 */
import { expect, test } from "@playwright/test";

import { adminCookies, openAs, uiName } from "./ui-helpers";

test.describe("审计登录日志 1:1", () => {
  test("用户筛选：键入并提交后不落错误态", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/audit/login-log");

    const filter = page.locator("#login-user-filter");
    await expect(filter).toBeVisible({ timeout: 20_000 });
    await filter.fill(uiName("no-such-user"));
    await filter.press("Enter");

    await expect(page.getByRole("table").or(page.getByText(/暂无|未找到/).first())).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/服务暂时不可用|加载失败/)).toHaveCount(0);
    await close();
  });
});

test.describe("OAuth 提供方 1:1", () => {
  test("列表渲染 → 新增向导可开可关", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/oauth-providers");

    await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /新增/ }).first().click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    await close();
  });
});
