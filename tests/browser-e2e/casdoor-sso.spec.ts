/**
 * 浏览器 E2E · Casdoor OIDC SSO 真实登录（测试环境 IdP）。
 *
 * 与 `tests/e2e/oidc-login.spec.ts`（bun，只验授权 URL / discovery）互补：
 * 本用例走完整授权码链路 —— CP 登录页 → IdP 登录表单 → 回调 → 管理台首页，
 * 用于验收「Casdoor id_token.roles 对象数组 → 角色映射」修复（提交 73ece45）。
 *
 * 门禁：缺少 `E2E_CASDOOR_USERNAME` / `E2E_CASDOOR_PASSWORD` 时整体 skip；
 * 凭据只从环境注入，禁止写入代码。IdP 主机默认 `auth-cn-dev.api.18bit.cn`。
 *
 * @remarks IdP 登录表单的 input 无 name/id（Casdoor v4.30 实测），只能按序定位；
 * 授权页在 URI 校验通过后约 7s 才渲染表单，故首屏等待放到 60s。
 */
import { expect } from "@playwright/test";

import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const IDP_HOST = process.env.E2E_CASDOOR_HOST ?? "auth-cn-dev.api.18bit.cn";
const IDP_USERNAME = process.env.E2E_CASDOOR_USERNAME ?? "";
const IDP_PASSWORD = process.env.E2E_CASDOOR_PASSWORD ?? "";

const ready = IDP_USERNAME.length > 0 && IDP_PASSWORD.length > 0;

test.describe("Casdoor SSO 真实登录", () => {
  test.skip(!ready, "需 E2E_CASDOOR_USERNAME / E2E_CASDOOR_PASSWORD（IdP 测试账号）");

  test("IdP 账号经授权码落到管理台并带 admin 角色", async ({ page }) => {
    test.setTimeout(180_000);

    await page.goto(`${BASE}/zh-CN/auth/sign-in`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page
      .getByRole("button", { name: /Casdoor SSO/i })
      .first()
      .click({ timeout: 30_000 });

    await page.waitForURL(new RegExp(IDP_HOST.replaceAll(".", "\\.")), { timeout: 60_000 });

    const inputs = page.locator("input");
    await inputs.nth(0).waitFor({ timeout: 60_000 });
    await inputs.nth(0).fill(IDP_USERNAME);
    await inputs.nth(1).fill(IDP_PASSWORD);

    const cpHost = new URL(BASE).host;
    await Promise.all([
      page.waitForURL((url) => url.host === cpHost, { timeout: 90_000 }),
      page.locator('button[type="submit"]').first().click(),
    ]);

    await page.waitForLoadState("domcontentloaded");
    expect(page.url(), "回调后应落在管理台（角色映射失败的典型表现是 LOGIN_DENIED 错误页）").toMatch(
      /\/(zh-CN|zh-HK|en)\/(admin|dashboard)/,
    );

    // 回调默认落 /dashboard（任何角色都能进）；管理台可见性才是 admin 证据，
    // 显式导航避免依赖 IdP 侧 callbackURL 配置。
    const locale = page.url().match(/\/(zh-CN|zh-HK|en)\//)?.[1] ?? "zh-CN";
    await page.goto(`${BASE}/${locale}/admin`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    // 管理台导航是 admin 角色的可见证据（普通用户看不到「用户管理」）
    await expect(page.getByRole("link", { name: /用户管理|Users/i }).first()).toBeVisible({
      timeout: 30_000,
    });
  });
});
