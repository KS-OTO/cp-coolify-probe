CREATE TABLE "policy_apply_records" (
	"id" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"policy_id" text NOT NULL,
	"account_id" text NOT NULL,
	"revision" integer NOT NULL,
	"etag" text NOT NULL,
	"result" text NOT NULL,
	"error_code" text,
	"applied_at" timestamp with time zone NOT NULL,
	"duration_ms" integer NOT NULL,
	"conflict_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "policy_apply_records" ADD CONSTRAINT "policy_apply_records_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_apply_records" ADD CONSTRAINT "policy_apply_records_policy_id_rule_sets_policy_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."rule_sets"("policy_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_apply_records" ADD CONSTRAINT "policy_apply_records_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "policy_apply_records_device_revision_uidx" ON "policy_apply_records" USING btree ("device_id","policy_id","revision");--> statement-breakpoint
CREATE INDEX "policy_apply_records_policy_idx" ON "policy_apply_records" USING btree ("policy_id");--> statement-breakpoint
CREATE INDEX "policy_apply_records_account_idx" ON "policy_apply_records" USING btree ("account_id");