-- 0045：身份收敛 expand（cp#181 P1）
--
-- - users 增加 last_auth_at / home_region
-- - 建立 user_admin_index 投影（业务写路径由 0046 触发器维护）
-- - 回填 last_auth_at（后台会话；APP 侧由 app-auth 节流写）
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_auth_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "home_region" text;--> statement-breakpoint
UPDATE "users" AS u
SET "last_auth_at" = s.max_created_at
FROM (
  SELECT "user_id", max("created_at") AS max_created_at
  FROM "sessions"
  GROUP BY "user_id"
) AS s
WHERE s."user_id" = u."id"
  AND (u."last_auth_at" IS NULL OR u."last_auth_at" < s.max_created_at);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_admin_index" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "has_app" boolean DEFAULT false NOT NULL,
  "active_devices" integer DEFAULT 0 NOT NULL,
  "total_devices" integer DEFAULT 0 NOT NULL,
  "policy_id" text,
  "policy_status" text,
  "consent_granted" integer DEFAULT 0 NOT NULL,
  "consent_revoked" integer DEFAULT 0 NOT NULL,
  "consent_unset" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_admin_index_has_app_idx" ON "user_admin_index" USING btree ("has_app");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_admin_index_policy_status_idx" ON "user_admin_index" USING btree ("policy_status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_admin_index_active_devices_idx" ON "user_admin_index" USING btree ("active_devices");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_admin_index_updated_at_idx" ON "user_admin_index" USING btree ("updated_at");
