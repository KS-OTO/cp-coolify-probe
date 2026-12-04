CREATE TABLE "idempotency_keys" (
	"id" text NOT NULL,
	"scope" text NOT NULL,
	"endpoint" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"response_code" text,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "idempotency_keys_202611" PARTITION OF "idempotency_keys" FOR VALUES FROM ('2026-11-01T00:00:00Z') TO ('2026-12-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "idempotency_keys_202612" PARTITION OF "idempotency_keys" FOR VALUES FROM ('2026-12-01T00:00:00Z') TO ('2027-01-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "idempotency_keys_202701" PARTITION OF "idempotency_keys" FOR VALUES FROM ('2027-01-01T00:00:00Z') TO ('2027-02-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "idempotency_keys_default" PARTITION OF "idempotency_keys" DEFAULT;
--> statement-breakpoint
CREATE TABLE "rule_sets" (
	"policy_id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"policy_revision" integer DEFAULT 1 NOT NULL,
	"entries_revision" integer DEFAULT 0 NOT NULL,
	"network_policy_revision" integer DEFAULT 1 NOT NULL,
	"merge_spec_version" text DEFAULT '1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rule_entries" (
	"entry_id" text PRIMARY KEY NOT NULL,
	"policy_id" text NOT NULL,
	"account_id" text NOT NULL,
	"kind" text NOT NULL,
	"entry_type" text NOT NULL,
	"pattern" text NOT NULL,
	"raw_pattern" text NOT NULL,
	"origin" text DEFAULT 'user' NOT NULL,
	"source_id" text,
	"note" text,
	"category" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rule_sets" ADD CONSTRAINT "rule_sets_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_entries" ADD CONSTRAINT "rule_entries_policy_id_rule_sets_policy_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."rule_sets"("policy_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_entries" ADD CONSTRAINT "rule_entries_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idempotency_keys_scope_endpoint_key_idx" ON "idempotency_keys" USING btree ("scope","endpoint","key");--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_idx" ON "idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rule_sets_account_active_uidx" ON "rule_sets" USING btree ("account_id") WHERE "rule_sets"."status" = 'active';--> statement-breakpoint
CREATE INDEX "rule_sets_account_idx" ON "rule_sets" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rule_entries_active_key_uidx" ON "rule_entries" USING btree ("policy_id","kind","entry_type","pattern") WHERE "rule_entries"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "rule_entries_policy_page_idx" ON "rule_entries" USING btree ("policy_id","updated_at","entry_id");--> statement-breakpoint
CREATE INDEX "rule_entries_account_kind_idx" ON "rule_entries" USING btree ("account_id","kind");--> statement-breakpoint
CREATE INDEX "rule_entries_tombstone_idx" ON "rule_entries" USING btree ("policy_id","deleted_at");