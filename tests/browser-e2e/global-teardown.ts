import { readFile, rm } from "node:fs/promises";

import { snapshotE2ERun, withE2ESql } from "../shared/e2e-db";
/**
 * Playwright 全局 teardown：导出本 run 的 E2E 数据快照（默认保留模式）。
 *
 * 与 bun 侧 `tests/e2e/zz-run-snapshot.spec.ts` 同口径：用户/组织/会话计数 +
 * `login_logs` / `operation_logs`，落盘 `test-results/e2e-data/<runId>.json`。
 */
import { E2E_ARTIFACT_DIR, E2E_KEEP_DATA } from "../shared/e2e-env";

/**
 * 若 setup 临时关闭过 captcha，则恢复原值并删除快照文件。
 *
 * 恢复失败只告警不抛出：teardown 抛错会掩盖真正的测试失败。
 */
async function restoreCaptcha(): Promise<void> {
  const file = `${E2E_ARTIFACT_DIR}/captcha-original.json`;
  try {
    const raw = await readFile(file, "utf8");
    const { enabled } = JSON.parse(raw) as { enabled?: string };
    await withE2ESql(async (sql) => {
      await sql`
        update system_settings set value = ${enabled ?? "false"}, updated_at = now()
        where key = 'security.captcha.enabled'
      `;
    });
    await rm(file, { force: true });
    console.log("🔒 E2E_UI_FULL：captcha 开关已恢复");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    console.warn("⚠️ captcha 恢复失败:", error);
  }
}

export default async function globalTeardown(): Promise<void> {
  await restoreCaptcha();
  if (!E2E_KEEP_DATA) return;
  try {
    await snapshotE2ERun();
  } catch (error) {
    console.warn("⚠️ Playwright E2E snapshot 导出失败:", error);
  }
}
