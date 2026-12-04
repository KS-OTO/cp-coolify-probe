-- 0047 rollback：重建 app_accounts 与两个冗余列（必须在 0046 rollback 之前执行）
CREATE TABLE IF NOT EXISTS "app_accounts" (
  "account_id" text PRIMARY KEY NOT NULL,
  "casdoor_sub" text NOT NULL,
  "idp_issuer" text NOT NULL,
  "email_masked" text,
  "display_name" text,
  "locale" text,
  "timezone" text,
  "last_auth_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
INSERT INTO "app_accounts" ("account_id", "casdoor_sub", "idp_issuer", "created_at", "updated_at")
SELECT u."id", coalesce(a."account_id", u."id"), coalesce(a."provider_id", 'better-auth'), u."created_at", u."updated_at"
FROM "users" AS u
LEFT JOIN LATERAL (
  SELECT acc."account_id", acc."provider_id"
  FROM "accounts" AS acc
  WHERE acc."user_id" = u."id"
  ORDER BY acc."created_at" ASC
  LIMIT 1
) AS a ON true
ON CONFLICT ("account_id") DO NOTHING;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_accounts_sub_issuer_uidx" ON "app_accounts" USING btree ("idp_issuer","casdoor_sub");--> statement-breakpoint
ALTER TABLE "rule_entries" ADD COLUMN IF NOT EXISTS "account_id" text;--> statement-breakpoint
UPDATE "rule_entries" AS e SET "account_id" = r."account_id" FROM "rule_sets" AS r WHERE r."policy_id" = e."policy_id";--> statement-breakpoint
ALTER TABLE "rule_entries" ALTER COLUMN "account_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rule_entries_account_kind_idx" ON "rule_entries" USING btree ("account_id","kind");--> statement-breakpoint
ALTER TABLE "policy_apply_records" ADD COLUMN IF NOT EXISTS "account_id" text;--> statement-breakpoint
UPDATE "policy_apply_records" AS p SET "account_id" = r."account_id" FROM "rule_sets" AS r WHERE r."policy_id" = p."policy_id";--> statement-breakpoint
ALTER TABLE "policy_apply_records" ALTER COLUMN "account_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "policy_apply_records_account_idx" ON "policy_apply_records" USING btree ("account_id");
