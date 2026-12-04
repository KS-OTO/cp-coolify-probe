/**
 * 1:1 界面回归：后台用户列表的 APP 视图（A12 列表 + A13 详情）。
 *
 * 路由已收敛：旧 `/admin/app-accounts*` 308 → `/admin/users?kind=app`（proxy 保留筛选语义），
 * 详情从行内「详情」按钮进入 `/admin/users/<accountId>`。
 *
 * 前置：被测库有种子数据 `acc_demo01`（1 设备）；槽位重建后需重灌。
 */
import { expect, test } from "@playwright/test";

import { adminCookies, openAs } from "./ui-helpers";

test.describe("APP 账号 1:1", () => {
  test("旧路由重定向 → 列表 → 详情：账号行可见、详情页标识一致", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/app-accounts");

    // 旧路由 308 到统一用户页，并保留 APP 筛选语义。
    await expect(page).toHaveURL(/\/admin\/users\?kind=app/, { timeout: 20_000 });

    const row = page.getByRole("row").filter({ hasText: "acc_demo01" }).first();
    await expect(row).toBeVisible({ timeout: 30_000 });

    // 桌面与移动端各渲染一份行操作，取当前可见的「详情」。
    await row
      .locator("button:visible", { hasText: /详情|Details/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/admin\/users\/acc_demo01/, { timeout: 20_000 });
    await expect(page.getByText("acc_demo01").first()).toBeVisible({ timeout: 20_000 });
    await close();
  });
});
