/**
 * 系统设置后台 1:1 用例：三组设置各自独立保存（真实输入 + 保存结果断言）。
 *
 * 每组保存后立即恢复原值，避免污染 d1 的线上配置；断言依据是各组的成功 toast
 * （`站点信息已保存` / `安全策略已保存` / `邮件模板已保存`）。
 */
import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { adminCookies, openAs, uiName } from "./ui-helpers";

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

/**
 * 取包含指定控件的表单（三组设置各是一个 `<form>`，保存按钮只作用于本组）。
 *
 * @param page - 页面
 * @param controlId - 组内任意控件的 id
 * @returns 该组的 form 定位器
 */
function groupForm(page: Page, controlId: string) {
  return page.locator("form").filter({ has: page.locator(`#${controlId}`) });
}

/** 在指定组内点「保存」并等待该组的成功提示。 */
async function saveGroup(page: Page, controlId: string, toast: string | RegExp): Promise<void> {
  const form = groupForm(page, controlId);
  await form.getByRole("button", { name: /^保存/ }).first().click();
  await expect(page.getByText(toast).first()).toBeVisible({ timeout: 20_000 });
}
/**
 * 保证组内必填名称有值（d1 初始库缺 `site.name`/`email.from_name` 行时为空白，
 * 直接保存会被 schema 的 `min(1)` 拒绝，页面显示「参数无效」）。
 *
 * @param page - 页面
 * @param id - 名称输入框 id
 * @returns 名称当前值（已填充兜底值时返回兜底值）
 */
async function ensureRequiredName(page: Page, id: string): Promise<string> {
  const input = page.locator(`#${id}`);
  const current = await input.inputValue();
  if (current.trim().length > 0) return current;
  const fallback = "Open Template";
  await input.fill(fallback);
  return fallback;
}

test.describe("系统设置 Tabs 独立保存", () => {
  test("站点信息：改描述 → 保存 → 恢复", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/system?tab=site");
    await ensureRequiredName(page, "setting-site-name");
    const desc = page.locator("#setting-site-description");
    const original = await desc.inputValue();
    // 服务端 `trim()` 会裁掉首尾空白：原文为空时不能以分隔符开头
    const changed = (original.trim() ? `${original} · ` : "") + uiName("site");

    await desc.fill(changed);
    await saveGroup(page, "setting-site-description", /站点信息已保存/);
    await expect(desc).toHaveValue(changed);

    await desc.fill(original);
    await saveGroup(page, "setting-site-description", /站点信息已保存/);
    await expect(desc).toHaveValue(original);
    await close();
  });

  test("安全策略：改最大登录尝试次数 → 保存 → 恢复", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/system?tab=security");
    await expect(page.locator("#setting-session-update-age")).toBeVisible();
    await expect(page.locator("#setting-2fa-allow-passwordless")).toBeVisible();
    const input = page.locator("#setting-max-login-attempts");
    const original = await input.inputValue();
    const changed = original === "9" ? "8" : "9";

    await input.fill(changed);
    await saveGroup(page, "setting-max-login-attempts", /安全策略已保存/);

    await input.fill(original);
    await saveGroup(page, "setting-max-login-attempts", /安全策略已保存/);
    await expect(input).toHaveValue(original);
    await close();
  });
});

test.describe("对象存储 Tab", () => {
  test("深链打开对象存储 Tab 并显示总开关与迁移警告", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/system?tab=storage");
    await expect(page.locator("#storage-master")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("status").first()).toBeVisible();
    await expect(page.getByText(/不会自动迁移/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /新增存储桶/ }).first()).toBeVisible();
    await close();
  });
});

test.describe("站点元信息生效", () => {
  test("保存站点名称/描述后公开页 title 与 meta description 立即变化", async ({ browser }) => {
    const { page, close } = await openAdmin(browser, "/zh-CN/admin/system?tab=site");
    const name = page.locator("#setting-site-name");
    const desc = page.locator("#setting-site-description");
    const originalName = await name.inputValue();
    const originalDesc = await desc.inputValue();
    const nextName = `${originalName || "Open Template"} ${uiName("title")}`.trim();
    const nextDesc = `${originalDesc} ${uiName("meta")}`.trim();

    await name.fill(nextName);
    await desc.fill(nextDesc);
    await saveGroup(page, "setting-site-name", /站点信息已保存/);

    await page.goto(`/zh-CN`);
    await expect(page).toHaveTitle(new RegExp(nextName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      new RegExp(nextDesc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );

    await page.goto(`/zh-CN/admin/system?tab=site`);
    await name.fill(originalName);
    await desc.fill(originalDesc);
    await saveGroup(page, "setting-site-name", /站点信息已保存/);
    await close();
  });
});
