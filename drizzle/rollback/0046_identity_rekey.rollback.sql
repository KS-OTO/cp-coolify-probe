-- 0046 rollback：反向映射回 app_accounts（依赖 0047 rollback 已重建表与两列）
DROP TRIGGER IF EXISTS user_admin_index_devices_ins ON "devices";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_devices_upd ON "devices";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_links_ins ON "device_account_links";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_links_upd ON "device_account_links";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_policies_ins ON "rule_sets";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_policies_upd ON "rule_sets";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_rule_files_ins ON "rule_files";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_consents_ins ON "stats_consents";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_consents_upd ON "stats_consents";--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_users_ins ON "users";--> statement-breakpoint
DROP FUNCTION IF EXISTS trg_user_admin_index_account_col();--> statement-breakpoint
DROP FUNCTION IF EXISTS trg_user_admin_index_user_col();--> statement-breakpoint
DROP FUNCTION IF EXISTS trg_user_admin_index_users();--> statement-breakpoint
DROP FUNCTION IF EXISTS sync_user_admin_index(text);--> statement-breakpoint
ALTER TABLE "devices" DROP CONSTRAINT IF EXISTS "devices_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "device_account_links" DROP CONSTRAINT IF EXISTS "device_account_links_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "rule_sets" DROP CONSTRAINT IF EXISTS "rule_sets_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" DROP CONSTRAINT IF EXISTS "stats_purge_jobs_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" DROP CONSTRAINT IF EXISTS "diagnostic_bundles_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "app_notifications" DROP CONSTRAINT IF EXISTS "app_notifications_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "app_feedback" DROP CONSTRAINT IF EXISTS "app_feedback_account_id_users_id_fk";--> statement-breakpoint
UPDATE "devices" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "device_account_links" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "rule_sets" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "rule_entries" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "policy_apply_records" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "stats_purge_jobs" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "diagnostic_bundles" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "app_notifications" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "app_feedback" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "device_sessions" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "stats_periods" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "stats_consents" AS t SET "account_id" = m."account_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "device_account_links" ADD CONSTRAINT "device_account_links_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "rule_sets" ADD CONSTRAINT "rule_sets_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" ADD CONSTRAINT "stats_purge_jobs_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" ADD CONSTRAINT "diagnostic_bundles_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "app_notifications" ADD CONSTRAINT "app_notifications_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "rule_entries" ADD CONSTRAINT "rule_entries_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "policy_apply_records" ADD CONSTRAINT "policy_apply_records_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "app_accounts"("account_id") ON DELETE cascade;--> statement-breakpoint
DROP INDEX IF EXISTS "app_accounts_user_id_uidx";--> statement-breakpoint
ALTER TABLE "app_accounts" DROP COLUMN IF EXISTS "user_id";
