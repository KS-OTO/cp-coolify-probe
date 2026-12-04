/**
 * Playwright 全局 setup（仅 `E2E_UI_FULL=1` 生效）：1:1 全覆盖轮的前置态整理。
 *
 * 背景：d1 线上启用了 Cloudflare Turnstile（`security.captcha.enabled=true`，
 * 端点含 `/sign-in/email`），无头浏览器无法解票据 → 所有需要管理员会话的
 * 用例都无法登录。全覆盖轮在 setup 里**临时**关闭开关，teardown 原值恢复。
 *
 * 仅在显式 `E2E_UI_FULL=1` 时执行，避免改变既有测试套件（含 captcha 拦截
 * 断言的用例）的默认语义。
 */
import { mkdir, writeFile } from "node:fs/promises";

import { withE2ESql } from "../shared/e2e-db";
import { E2E_ARTIFACT_DIR } from "../shared/e2e-env";

const RESTORE_FILE = `${E2E_ARTIFACT_DIR}/captcha-original.json`;

/** setup 主流程。 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_UI_FULL !== "1") return;
  await mkdir(E2E_ARTIFACT_DIR, { recursive: true });
  await withE2ESql(async (sql) => {
    const rows = await sql`
      select key, value from system_settings
      where key in ('security.captcha.enabled', 'security.captcha.endpoints')
    `;
    const enabled = rows.find((r) => r.key === "security.captcha.enabled")?.value ?? "false";
    const endpoints = rows.find((r) => r.key === "security.captcha.endpoints")?.value ?? "";
    await writeFile(RESTORE_FILE, JSON.stringify({ enabled }), "utf8");
    if (enabled !== "true") return;
    if (!endpoints.includes("/sign-in/email")) return;
    await sql`
      update system_settings set value = 'false', updated_at = now()
      where key = 'security.captcha.enabled'
    `;
    console.log("🔓 E2E_UI_FULL：已临时关闭 captcha（teardown 恢复原值）");
  });
}
