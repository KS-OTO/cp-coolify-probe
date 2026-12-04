CREATE TABLE "oauth_login_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"roles" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"consumed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "oauth_providers" ADD COLUMN "role_claim" text DEFAULT 'roles' NOT NULL;--> statement-breakpoint
CREATE INDEX "oauth_login_attempts_provider_id_account_id_created_at_index" ON "oauth_login_attempts" USING btree ("provider_id","account_id","created_at");--> statement-breakpoint
-- M6: 存量 Casdoor 源角色来源回填（实证：Casdoor userinfo.roles 为空，type 可用），幂等
UPDATE oauth_providers SET role_claim = 'type' WHERE provider_id = 'casdoor' AND role_claim = 'roles';
