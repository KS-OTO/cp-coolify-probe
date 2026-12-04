CREATE TABLE "diagnostic_bundles" (
	"id" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"account_id" text,
	"bundle_sha256" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"includes_logs" boolean DEFAULT false NOT NULL,
	"bundle_version" text,
	"sensitive_scan_state" text NOT NULL,
	"scanner_version" text NOT NULL,
	"finding_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'awaiting_upload' NOT NULL,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" ADD CONSTRAINT "diagnostic_bundles_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnostic_bundles" ADD CONSTRAINT "diagnostic_bundles_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "diagnostic_bundles_device_digest_uidx" ON "diagnostic_bundles" USING btree ("device_id","bundle_sha256");--> statement-breakpoint
CREATE INDEX "diagnostic_bundles_device_created_idx" ON "diagnostic_bundles" USING btree ("device_id","created_at");