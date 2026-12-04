CREATE TABLE "app_notifications" (
	"id" text NOT NULL,
	"account_id" text NOT NULL,
	"device_id" text,
	"kind" text NOT NULL,
	"title_key" text NOT NULL,
	"body_key" text NOT NULL,
	"deep_link" text,
	"read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp with time zone,
	"source" text DEFAULT 'cloud' NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"related_entity_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "app_notifications_pkey" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "app_notifications_202611" PARTITION OF "app_notifications" FOR VALUES FROM ('2026-11-01T00:00:00Z') TO ('2026-12-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "app_notifications_202612" PARTITION OF "app_notifications" FOR VALUES FROM ('2026-12-01T00:00:00Z') TO ('2027-01-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "app_notifications_202701" PARTITION OF "app_notifications" FOR VALUES FROM ('2027-01-01T00:00:00Z') TO ('2027-02-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "app_notifications_202702" PARTITION OF "app_notifications" FOR VALUES FROM ('2027-02-01T00:00:00Z') TO ('2027-03-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "app_notifications_202703" PARTITION OF "app_notifications" FOR VALUES FROM ('2027-03-01T00:00:00Z') TO ('2027-04-01T00:00:00Z');--> statement-breakpoint
CREATE TABLE "app_notifications_default" PARTITION OF "app_notifications" DEFAULT;
--> statement-breakpoint
CREATE TABLE "app_feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"account_id" text,
	"client_feedback_id" text NOT NULL,
	"category" text NOT NULL,
	"content" text NOT NULL,
	"contact_email" text,
	"page" text,
	"include_diagnostics" boolean DEFAULT false NOT NULL,
	"diagnostic_bundle_id" text,
	"trace_id" text,
	"app_version" text NOT NULL,
	"os" text NOT NULL,
	"locale" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_notifications" ADD CONSTRAINT "app_notifications_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_notifications" ADD CONSTRAINT "app_notifications_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_account_id_app_accounts_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."app_accounts"("account_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_diagnostic_bundle_id_diagnostic_bundles_id_fk" FOREIGN KEY ("diagnostic_bundle_id") REFERENCES "public"."diagnostic_bundles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_notifications_account_created_idx" ON "app_notifications" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "app_notifications_device_created_idx" ON "app_notifications" USING btree ("device_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "app_feedback_device_client_uidx" ON "app_feedback" USING btree ("device_id","client_feedback_id");--> statement-breakpoint
CREATE INDEX "app_feedback_device_created_idx" ON "app_feedback" USING btree ("device_id","created_at");