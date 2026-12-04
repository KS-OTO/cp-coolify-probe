-- 0050：APP 旧 ULID 账号 → users.id 兜底映射（cp#181 收尾）
--
-- 背景：0047 删除 app_accounts 后，旧 `/admin/app-accounts/<ULID>` 深链无法
-- 再解析。0046 在重映射阶段把 `app_accounts(account_id, user_id)` 写入本表；
-- 已应用 0046 的库在此迁移中只建空表（历史 ID 不可重建，Casdoor 从未上线，
-- 仅影响测试/演示链接）。
CREATE TABLE IF NOT EXISTS "app_account_legacy_ids" (
  "old_account_id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_account_legacy_ids_user_id_idx"
  ON "app_account_legacy_ids" USING btree ("user_id");
