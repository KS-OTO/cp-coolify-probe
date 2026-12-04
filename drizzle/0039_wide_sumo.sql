CREATE TABLE "stats_periods" (
	"device_id" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"account_id" text,
	"period_end" timestamp with time zone NOT NULL,
	"bucket_minutes" integer DEFAULT 5 NOT NULL,
	"tz_offset_minutes" integer NOT NULL,
	"total_queries" integer NOT NULL,
	"p50_hist" jsonb NOT NULL,
	"dimensions" jsonb NOT NULL,
	"protocol_share" jsonb NOT NULL,
	"top_domains" jsonb NOT NULL,
	"top_ips" jsonb NOT NULL,
	"truncated_domains" boolean DEFAULT false NOT NULL,
	"truncated_ips" boolean DEFAULT false NOT NULL,
	"payload_bytes" integer NOT NULL,
	"k_anonymity" integer DEFAULT 3 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stats_periods_pk" PRIMARY KEY("device_id","period_start")
);
--> statement-breakpoint
ALTER TABLE "stats_periods" ADD CONSTRAINT "stats_periods_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stats_periods_account_start_idx" ON "stats_periods" USING btree ("account_id","period_start");--> statement-breakpoint
CREATE INDEX "stats_periods_start_idx" ON "stats_periods" USING btree ("period_start");