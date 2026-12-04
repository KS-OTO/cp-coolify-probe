CREATE TABLE "stats_purge_jobs" (
	"purge_job_id" text PRIMARY KEY NOT NULL,
	"owner_key" text NOT NULL,
	"account_id" text,
	"scope" text NOT NULL,
	"device_id" text,
	"day" text,
	"tz_offset_minutes" integer,
	"status" text DEFAULT 'completed' NOT NULL,
	"deleted_buckets" integer DEFAULT 0 NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" ADD CONSTRAINT "stats_purge_jobs_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stats_purge_jobs" ADD CONSTRAINT "stats_purge_jobs_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stats_purge_jobs_scope_uidx" ON "stats_purge_jobs" USING btree ("owner_key","scope",coalesce("device_id", ''),coalesce("day", ''));--> statement-breakpoint
CREATE INDEX "stats_purge_jobs_account_idx" ON "stats_purge_jobs" USING btree ("account_id","effective_at");--> statement-breakpoint
CREATE INDEX "stats_purge_jobs_device_idx" ON "stats_purge_jobs" USING btree ("device_id");