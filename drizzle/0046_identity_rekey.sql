-- 0046：身份收敛 rekey（cp#181 P1）
--
-- 目标：业务外键指向 users.id；app_accounts 仅作为反向映射资产保留到 0047。
-- 步骤：
--   1. app_accounts 增加 user_id 并从 accounts(provider_id='casdoor') 回填
--   2. 7 个 FK 列 + 3 个快照列 + 2 个冗余列的值从 ULID 重映射为 users.id
--   3. 动态删除所有指向 app_accounts 的 FK，再按原 onDelete 语义指向 users
--   4. 建立 user_admin_index 触发器（0046 阶段列名仍为 account_id）
ALTER TABLE "app_accounts" ADD COLUMN IF NOT EXISTS "user_id" text;--> statement-breakpoint
UPDATE "app_accounts" AS a
SET "user_id" = acc."user_id"
FROM "accounts" AS acc
WHERE acc."provider_id" = 'casdoor'
  AND acc."account_id" = a."casdoor_sub"
  AND a."user_id" IS NULL;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "app_accounts" WHERE "user_id" IS NULL) THEN
    RAISE EXCEPTION '0046: app_accounts rows without users mapping; resolve before rekey';
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_accounts_user_id_uidx" ON "app_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_account_legacy_ids" (
  "old_account_id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_account_legacy_ids_user_id_idx"
  ON "app_account_legacy_ids" USING btree ("user_id");--> statement-breakpoint
INSERT INTO "app_account_legacy_ids" ("old_account_id", "user_id")
SELECT "account_id", "user_id" FROM "app_accounts"
ON CONFLICT ("old_account_id") DO NOTHING;--> statement-breakpoint
UPDATE "devices" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "device_account_links" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "rule_sets" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "rule_entries" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "policy_apply_records" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "stats_purge_jobs" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "diagnostic_bundles" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "app_notifications" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "app_feedback" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "device_sessions" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "stats_periods" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
UPDATE "stats_consents" AS t SET "account_id" = m."user_id" FROM "app_accounts" AS m WHERE t."account_id" = m."account_id";--> statement-breakpoint
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conrelid::regclass AS tbl, conname
    FROM pg_constraint
    WHERE confrelid = 'app_accounts'::regclass AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "devices" DROP CONSTRAINT IF EXISTS "devices_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE set null NOT VALID;--> statement-breakpoint
ALTER TABLE "devices" VALIDATE CONSTRAINT "devices_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "device_account_links" DROP CONSTRAINT IF EXISTS "device_account_links_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "device_account_links" ADD CONSTRAINT "device_account_links_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE cascade NOT VALID;--> statement-breakpoint
ALTER TABLE "device_account_links" VALIDATE CONSTRAINT "device_account_links_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "rule_sets" DROP CONSTRAINT IF EXISTS "rule_sets_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "rule_sets" ADD CONSTRAINT "rule_sets_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE cascade NOT VALID;--> statement-breakpoint
ALTER TABLE "rule_sets" VALIDATE CONSTRAINT "rule_sets_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" DROP CONSTRAINT IF EXISTS "stats_purge_jobs_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" ADD CONSTRAINT "stats_purge_jobs_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE cascade NOT VALID;--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" VALIDATE CONSTRAINT "stats_purge_jobs_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" DROP CONSTRAINT IF EXISTS "diagnostic_bundles_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" ADD CONSTRAINT "diagnostic_bundles_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE set null NOT VALID;--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" VALIDATE CONSTRAINT "diagnostic_bundles_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "app_feedback" DROP CONSTRAINT IF EXISTS "app_feedback_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE set null NOT VALID;--> statement-breakpoint
ALTER TABLE "app_feedback" VALIDATE CONSTRAINT "app_feedback_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "app_notifications" DROP CONSTRAINT IF EXISTS "app_notifications_account_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "app_notifications" ADD CONSTRAINT "app_notifications_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "users"("id") ON DELETE cascade;--> statement-breakpoint
CREATE OR REPLACE FUNCTION sync_user_admin_index(p_user_id text) RETURNS void AS $$
BEGIN
  IF p_user_id IS NULL OR p_user_id = '' THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "users" WHERE "id" = p_user_id) THEN
    RETURN;
  END IF;
  INSERT INTO "user_admin_index" ("user_id") VALUES (p_user_id)
  ON CONFLICT ("user_id") DO NOTHING;
  UPDATE "user_admin_index" AS u SET
    "has_app" = EXISTS (SELECT 1 FROM "devices" d WHERE d."account_id" = p_user_id)
      OR EXISTS (SELECT 1 FROM "device_account_links" l WHERE l."account_id" = p_user_id)
      OR EXISTS (SELECT 1 FROM "rule_sets" r WHERE r."account_id" = p_user_id)
      OR EXISTS (SELECT 1 FROM "rule_files" f WHERE f."user_id" = p_user_id),
    "active_devices" = (SELECT count(*) FROM "devices" d WHERE d."account_id" = p_user_id AND d."status" = 'active'),
    "total_devices" = (SELECT count(*) FROM "devices" d WHERE d."account_id" = p_user_id AND d."status" <> 'removed'),
    "policy_id" = (SELECT r."policy_id" FROM "rule_sets" r WHERE r."account_id" = p_user_id ORDER BY r."created_at" ASC LIMIT 1),
    "policy_status" = (SELECT r."status" FROM "rule_sets" r WHERE r."account_id" = p_user_id ORDER BY r."created_at" ASC LIMIT 1),
    "consent_granted" = (SELECT count(*) FROM "stats_consents" s WHERE s."account_id" = p_user_id AND s."state" = 'granted'),
    "consent_revoked" = (SELECT count(*) FROM "stats_consents" s WHERE s."account_id" = p_user_id AND s."state" = 'revoked'),
    "consent_unset" = GREATEST(
      (SELECT count(*) FROM "devices" d WHERE d."account_id" = p_user_id AND d."status" <> 'removed')
      - (SELECT count(*) FROM "stats_consents" s WHERE s."account_id" = p_user_id AND s."state" IN ('granted','revoked')),
      0
    ),
    "updated_at" = now()
  WHERE u."user_id" = p_user_id;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_user_admin_index_account_col() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM sync_user_admin_index(OLD."account_id");
    RETURN NULL;
  END IF;
  PERFORM sync_user_admin_index(NEW."account_id");
  IF TG_OP = 'UPDATE' AND NEW."account_id" IS DISTINCT FROM OLD."account_id" THEN
    PERFORM sync_user_admin_index(OLD."account_id");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_user_admin_index_user_col() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM sync_user_admin_index(OLD."user_id");
    RETURN NULL;
  END IF;
  PERFORM sync_user_admin_index(NEW."user_id");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_user_admin_index_users() RETURNS trigger AS $$
BEGIN
  PERFORM sync_user_admin_index(NEW."id");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_devices_ins ON "devices";--> statement-breakpoint
CREATE TRIGGER user_admin_index_devices_ins AFTER INSERT OR DELETE ON "devices" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_devices_upd ON "devices";--> statement-breakpoint
CREATE TRIGGER user_admin_index_devices_upd AFTER UPDATE OF status, account_id ON "devices" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_links_ins ON "device_account_links";--> statement-breakpoint
CREATE TRIGGER user_admin_index_links_ins AFTER INSERT OR DELETE ON "device_account_links" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_links_upd ON "device_account_links";--> statement-breakpoint
CREATE TRIGGER user_admin_index_links_upd AFTER UPDATE OF status, account_id ON "device_account_links" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_policies_ins ON "rule_sets";--> statement-breakpoint
CREATE TRIGGER user_admin_index_policies_ins AFTER INSERT OR DELETE ON "rule_sets" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_policies_upd ON "rule_sets";--> statement-breakpoint
CREATE TRIGGER user_admin_index_policies_upd AFTER UPDATE OF status, account_id ON "rule_sets" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_rule_files_ins ON "rule_files";--> statement-breakpoint
CREATE TRIGGER user_admin_index_rule_files_ins AFTER INSERT OR DELETE ON "rule_files" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_user_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_consents_ins ON "stats_consents";--> statement-breakpoint
CREATE TRIGGER user_admin_index_consents_ins AFTER INSERT OR DELETE ON "stats_consents" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_consents_upd ON "stats_consents";--> statement-breakpoint
CREATE TRIGGER user_admin_index_consents_upd AFTER UPDATE OF state, account_id ON "stats_consents" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_account_col();--> statement-breakpoint
DROP TRIGGER IF EXISTS user_admin_index_users_ins ON "users";--> statement-breakpoint
CREATE TRIGGER user_admin_index_users_ins AFTER INSERT ON "users" FOR EACH ROW EXECUTE FUNCTION trg_user_admin_index_users();--> statement-breakpoint
INSERT INTO "user_admin_index" ("user_id") SELECT "id" FROM "users" ON CONFLICT ("user_id") DO NOTHING;--> statement-breakpoint
SELECT sync_user_admin_index("id") FROM "users";
