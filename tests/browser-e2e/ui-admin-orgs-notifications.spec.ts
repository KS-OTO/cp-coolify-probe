/**
 * 1:1 界面回归：组织管理与站内通知（2026-11-25 全覆盖轮）。
 *
 * 覆盖点（真实输入 → 断言保存后的界面回显）：
 * - 组织：新增（名称/描述真实键入）→ 行内改名 → 删除（二次确认）；
 * - 通知：按角色发送站内通知（标题/正文真实键入）→ 成功提示含人数。
 *
 * 环境：默认本机 3100；`E2E_BASE_URL` 指向线上时需同时给 `E2E_DATABASE_URL`。
 */
import { expect, test } from "@playwright/test";

import { adminCookies, openAs, uiName } from "./ui-helpers";

test.describe("组织管理 1:1", () => {
  test("新增 → 改名 → 删除", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/organizations");
    const name = uiName("org");

    await page
      .getByRole("button", { name: /^新增组织$/ })
      .first()
      .click();
    await page.locator("#org-name").fill(name);
    await page.locator("#org-desc").fill("e2e 组织描述");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^保存$/ })
      .click();
    await expect(page.getByRole("cell", { name, exact: true })).toBeVisible({ timeout: 20_000 });

    const row = page.getByRole("row").filter({ hasText: name });
    const renamed = `${name}-x`;
    await row.getByRole("button", { name: /^编辑$/ }).click();
    await page.locator("#org-name").fill(renamed);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^保存$/ })
      .click();
    await expect(page.getByRole("cell", { name: renamed, exact: true })).toBeVisible({
      timeout: 20_000,
    });

    const renamedRow = page.getByRole("row").filter({ hasText: renamed });
    await renamedRow.getByRole("button", { name: /^删除$/ }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: /^(删除|确认)$/ })
      .first()
      .click();
    await expect(page.getByText(/已删除/).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("cell", { name: renamed, exact: true })).toHaveCount(0);
    await close();
  });
});

test.describe("通知 1:1", () => {
  test("按角色发送：标题/正文真实键入 → 成功提示", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/notifications");
    const title = uiName("notice");

    await page
      .getByRole("button", { name: /^发送通知$/ })
      .first()
      .click();
    await page.locator("#send-notification-title").fill(title);
    await page.locator("#send-notification-body").fill("e2e 自动化发送，可忽略。");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^发送$/ })
      .click();
    await expect(page.getByText(/已发送给/).first()).toBeVisible({ timeout: 30_000 });
    await close();
  });
});
