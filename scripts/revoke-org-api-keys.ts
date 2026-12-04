/**
 * 组织 API Key 清退脚本（2026-11-10 第三轮架构裁决）。
 *
 * 背景：租户作用域 oRPC 契约落地前，组织 Key 会把凭证解析为组织 owner/admin
 * 的平台用户，存在跨租户/用户级端点越界风险。服务端已冻结签发与消费；本脚本
 * 负责把存量 active 组织 Key 置为 `enabled=false`，保证解冻前数据面也清零。
 *
 * 用法：
 * ```bash
 * bun --env-file=.env.local run scripts/revoke-org-api-keys.ts            # dry-run
 * bun --env-file=.env.local run scripts/revoke-org-api-keys.ts --apply    # 执行
 * ```
 *
 * @remarks 不删除行（保留审计与归属），不触碰个人 Key、legacy 表。执行前请备份
 * `apikey`；脚本幂等，重复执行只处理仍 active 的行。
 */
import postgres from "postgres";

const APPLY = process.argv.includes("--apply");

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL 未设置");
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ id: string; reference_id: string; metadata: string | null }[]>`
      select id, reference_id, metadata::text as metadata
      from apikey
      where config_id = 'organization' and enabled = true
      order by created_at asc
    `;
    console.log(`组织 API Key active 行数：${rows.length}`);
    for (const row of rows) {
      console.log(`  ${row.id}  org=${row.reference_id}  metadata=${row.metadata ?? "null"}`);
    }
    if (!APPLY || rows.length === 0) {
      console.log(APPLY ? "无可清退行。" : "dry-run：加 --apply 执行清退。");
      return;
    }
    const updated = await sql`
      update apikey
      set enabled = false, updated_at = now()
      where config_id = 'organization' and enabled = true
      returning id
    `;
    console.log(`✅ 已清退 ${updated.length} 条组织 API Key。`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error("❌ 组织 API Key 清退失败：", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
