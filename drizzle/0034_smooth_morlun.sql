CREATE TABLE "app_accounts" (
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
);
--> statement-breakpoint
CREATE TABLE "device_account_links" (
	"link_id" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"account_id" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"joined_via" text DEFAULT 'claim' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "device_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"account_id" text,
	"consent_epoch" integer DEFAULT 0 NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sliding_expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"device_id" text PRIMARY KEY NOT NULL,
	"account_id" text,
	"name" text NOT NULL,
	"platform" text NOT NULL,
	"app_version" text,
	"role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"public_key_spki" text,
	"resume_code_hash" text,
	"resume_code_expires_at" timestamp with time zone,
	"last_heartbeat_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"slot_held" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"description" text,
	"fallback" text DEFAULT 'off' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
ALTER TABLE "device_account_links" ADD CONSTRAINT "device_account_links_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_account_links" ADD CONSTRAINT "device_account_links_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_sessions" ADD CONSTRAINT "device_sessions_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_accounts_sub_issuer_uidx" ON "app_accounts" USING btree ("idp_issuer","casdoor_sub");--> statement-breakpoint
CREATE INDEX "app_accounts_created_at_idx" ON "app_accounts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "device_account_links_device_idx" ON "device_account_links" USING btree ("device_id","status");--> statement-breakpoint
CREATE INDEX "device_account_links_account_idx" ON "device_account_links" USING btree ("account_id","status");--> statement-breakpoint
CREATE INDEX "device_sessions_device_idx" ON "device_sessions" USING btree ("device_id","revoked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "device_sessions_active_uidx" ON "device_sessions" USING btree ("device_id") WHERE "device_sessions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "devices_account_idx" ON "devices" USING btree ("account_id","status");--> statement-breakpoint
CREATE INDEX "devices_last_seen_idx" ON "devices" USING btree ("last_seen_at");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_resume_code_uidx" ON "devices" USING btree ("resume_code_hash");