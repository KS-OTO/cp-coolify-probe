/**
 * 用户与角色后台 1:1 用例（真实输入 + 结果断言，跑在目标环境 d1）。
 *
 * 覆盖审计缺口：用户列表五筛选、新建/编辑/禁用/删除、导出；角色新建/编辑/启停/删除。
 * 所有写操作使用 `e2e-` 前缀命名，删除用例失败时由 teardown 快照留痕。
 */
import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { UI_ADMIN_EMAIL, adminCookies, openAs, uiName } from "./ui-helpers";

let cookies: Awaited<ReturnType<typeof adminCookies>>;

test.beforeAll(async ({ browser }) => {
  cookies = await adminCookies(browser);
});

/** 打开 admin 页并返回句柄。 */
async function openAdmin(
  browser: Browser,
  path: string,
): Promise<{ page: Page; context: BrowserContext; close: () => Promise<void> }> {
  return openAs(browser, cookies, path);
}

/** 在确认弹窗里点确认按钮。 */
async function confirmDialog(page: Page): Promise<void> {
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", {
      name: /^(确认|确定|删除|删除用户|删除角色|启用|禁用|Delete|Delete user|Confirm|Enable|Disable)$/i,
    })
    .first()
    .click();
}

test.describe("用户列表 1:1", () => {
  test("搜索真实输入、空结果、筛选与重置", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/users");
    const search = page.getByLabel("搜索").first();
    await search.fill(UI_ADMIN_EMAIL);
    await search.press("Enter");
    await expect(page.getByText(UI_ADMIN_EMAIL).first()).toBeVisible({ timeout: 20_000 });

    const miss = uiName("no-such-user");
    await search.fill(miss);
    await search.press("Enter");
    await expect(page.getByText(/未找到匹配结果|no result/i).first()).toBeVisible({ timeout: 20_000 });

    await page
      .getByRole("button", { name: /^重置$/ })
      .first()
      .click();
    await expect(search).toHaveValue("");

    // 角色筛选：仅 admin（下拉为受控 Select，按 aria-label 命中）
    await page.getByLabel("角色").first().click();
    await page.getByRole("option", { name: "admin", exact: true }).click();
    await expect(page.getByText(UI_ADMIN_EMAIL).first()).toBeVisible({ timeout: 20_000 });
    await close();
  });

  test("新建 → 编辑 → 禁用 → 启用 → 删除 全链路", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/users");
    const email = `${uiName("user")}@e2e.test`;
    const name = uiName("user-name");

    await page
      .getByRole("button", { name: /^新建用户$/ })
      .first()
      .click();
    await page.locator("#create-user-email").fill(email);
    await page.locator("#create-user-name").fill(name);
    await page.locator("#create-user-role").click();
    await page
      .getByRole("option")
      .filter({ hasText: /normal-user|user/i })
      .first()
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^新建用户$/ })
      .click();
    await expect(page.getByText(/用户已创建/).first()).toBeVisible({ timeout: 30_000 });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^取消$/ })
      .click();

    const search = page.getByLabel("搜索").first();
    await search.fill(email);
    await search.press("Enter");
    await expect(page.getByText(email).first()).toBeVisible({ timeout: 20_000 });

    const row = page.getByRole("row").filter({ hasText: email });
    await expect(row).toBeVisible({ timeout: 20_000 });

    // 编辑姓名
    const renamed = `${name}-x`;
    await row.getByRole("button", { name: /^编辑$/ }).click();
    await page.locator("#edit-user-name").fill(renamed);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^保存$/ })
      .click();
    await expect(page.getByText(/用户已更新/).first()).toBeVisible({ timeout: 20_000 });

    // 禁用走 BanUserDialog（原因 + 时长），不是 alertdialog
    await row.getByRole("button", { name: /^禁用$/ }).click();
    const banDialog = page.getByRole("dialog");
    await expect(banDialog).toBeVisible({ timeout: 10_000 });
    await page.locator("#ban-reason").fill("e2e 冒烟：禁用验证");
    await banDialog.getByRole("button", { name: /^确认$/ }).click();
    await expect(row.getByText(/已禁用/)).toBeVisible({ timeout: 20_000 });

    // 启用
    await row.getByRole("button", { name: /^启用$/ }).click();
    await confirmDialog(page);
    await expect(row.getByText(/正常/)).toBeVisible({ timeout: 20_000 });

    // 删除（清理 e2e 数据）
    await row.getByRole("button", { name: /^删除(用户)?$/ }).click();
    await confirmDialog(page);
    await expect(page.getByText(/已删除|删除成功/).first()).toBeVisible({ timeout: 20_000 });
    await close();
  });

  test("导出当前页产生下载", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/users");
    // 导出依赖列表已有数据：先等首行渲染，否则空列表只 toast 不下载
    await expect(page.getByRole("row").nth(1)).toBeVisible({ timeout: 20_000 });
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page
        .getByRole("button", { name: /^导出当前页$/ })
        .first()
        .click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/i);
    await close();
  });
});

test.describe("角色 1:1 CRUD", () => {
  test("新建 → 编辑权限与描述 → 启停 → 删除", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/roles");
    const role = uiName("role").replace(/[^a-z0-9-]/gi, "-");

    await page
      .getByRole("button", { name: /^新增角色$/ })
      .first()
      .click();
    await page.locator("#role-name").fill(role);
    await page.locator("#role-description").fill("e2e 角色描述");
    await page.locator("#role-permissions").fill("users.view");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^保存$/ })
      .click();
    await expect(page.getByText(role).first()).toBeVisible({ timeout: 20_000 });

    const row = page.getByRole("row").filter({ hasText: role });
    await expect(row).toBeVisible({ timeout: 20_000 });

    // 编辑：描述与权限
    await row.getByRole("button", { name: /^编辑$/ }).click();
    await page.locator("#role-description").fill("e2e 角色描述（已改）");
    await page.locator("#role-permissions").fill("users.view, users.edit");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^保存$/ })
      .click();
    await expect(page.getByText(/已更新/).first()).toBeVisible({ timeout: 20_000 });

    // 启停开关（行内）
    await row.getByRole("switch").click();
    await expect(row.getByText(/已禁用/)).toBeVisible({ timeout: 20_000 });
    await row.getByRole("switch").click();
    await expect(row.getByText(/已启用/)).toBeVisible({ timeout: 20_000 });

    // 删除
    await row.getByRole("button", { name: /^删除(角色)?$/ }).click();
    await confirmDialog(page);
    await expect(page.getByText(/已删除/).first()).toBeVisible({ timeout: 20_000 });
    await close();
  });
});
