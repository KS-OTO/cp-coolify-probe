/**
 * 1:1 界面回归：偏好时区与 API Key 检索（2026-11-25 全覆盖轮）。
 *
 * 覆盖点：
 * - `/dashboard/settings/preferences`：时区为真实受控 Select，切换后写库并回显，
 *   刷新页面仍保持（审计发现旧实现保存失败静默无声，已补 toast.error）；
 * - `/admin/api-keys`：搜索框真实键入 + 提交，空结果文案可见。
 */
import { expect, test } from "@playwright/test";

import { adminCookies, openAs, uiName } from "./ui-helpers";

test.describe("偏好设置 1:1", () => {
  test("时区：切换 → 写库回显 → 刷新保持 → 复原", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/dashboard/settings/preferences");

    const trigger = page.locator("#pref-timezone");
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    const original = (await trigger.textContent())?.trim() ?? "";
    const target = original.includes("Asia/Tokyo") ? "Asia/Shanghai" : "Asia/Tokyo";

    await trigger.click();
    await page.getByRole("option", { name: target, exact: true }).click();
    await expect(trigger).toHaveText(new RegExp(target), { timeout: 20_000 });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("#pref-timezone")).toHaveText(new RegExp(target), {
      timeout: 20_000,
    });

    await page.locator("#pref-timezone").click();
    await page.getByRole("option", { name: original, exact: true }).click();
    await expect(page.locator("#pref-timezone")).toHaveText(new RegExp(original), {
      timeout: 20_000,
    });
    await close();
  });
});

test.describe("API Key 检索 1:1", () => {
  test("搜索：真实键入 → 空结果", async ({ browser }) => {
    const cookies = await adminCookies(browser);
    const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/api-keys");

    const search = page.getByPlaceholder(/搜索|搜尋|Search/).first();
    await search.fill(uiName("no-such-key"));
    await search.press("Enter");
    await expect(page.getByText(/未找到匹配结果|暂无/).first()).toBeVisible({ timeout: 20_000 });
    await close();
  });
});
