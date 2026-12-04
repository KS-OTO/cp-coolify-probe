/**
 * 邮件网关管理面 E2E（槽位线上验收）：勾选账号 → 保存 → 路由落库且可回读。
 *
 * @remarks 依赖槽位 seed 的首个 SMTP 账号；首次运行前网关可能为空，用例负责接入并把优先级/额度设为可预期值。
 */
import { expect, test } from "@playwright/test";

import "./pw-test";
import { adminCookies, expectText, openAs, waitForHydration, withE2ESql } from "./ui-helpers";

const PROVIDER_NAME = process.env.E2E_GATEWAY_PROVIDER ?? "Mailpit";

test("邮件网关：勾选账号并保存 → 网关路由落库 → 重载后勾选态保持", async ({ browser }) => {
  test.setTimeout(120_000);
  const cookies = await adminCookies(browser);
  const { page, close } = await openAs(browser, cookies, "/zh-CN/admin/email");

  try {
    await waitForHydration(page);
    await expectText(page, "邮件网关");

    const gatewaySwitch = page.getByRole("switch", { name: PROVIDER_NAME }).first();
    await expect(gatewaySwitch).toBeVisible({ timeout: 20_000 });
    if ((await gatewaySwitch.getAttribute("aria-checked")) !== "true") await gatewaySwitch.click();

    await page.locator('[id^="priority-"]').first().fill("1");
    await page.locator('[id^="limit-"]').first().fill("100000");
    await page.locator('[id^="retries-"]').first().fill("2");

    await page.getByRole("button", { name: "保存网关" }).click();
    await expectText(page, "邮件网关已保存", 30_000);

    const providerId = (await gatewaySwitch.getAttribute("id"))?.replace("gateway-", "") ?? "";
    const rows = await withE2ESql(
      (sql) => sql<{ priority: number; daily_limit: number; max_retries: number }[]>`
        select priority, daily_limit, max_retries from email_gateway_routes
        where gateway_id = 'default' and provider_id = ${providerId}
      `,
    );
    expect(rows[0]?.priority).toBe(1);
    expect(rows[0]?.daily_limit).toBe(100000);
    expect(rows[0]?.max_retries).toBe(2);

    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    const afterReload = page.getByRole("switch", { name: PROVIDER_NAME }).first();
    await expect(afterReload).toBeVisible({ timeout: 20_000 });
    await expect(afterReload).toHaveAttribute("aria-checked", "true");
  } finally {
    await close();
  }
});
