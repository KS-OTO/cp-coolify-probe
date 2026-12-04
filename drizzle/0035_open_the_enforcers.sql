CREATE TABLE "stats_consents" (
	"consent_id" text NOT NULL,
	"device_id" text PRIMARY KEY NOT NULL,
	"account_id" text,
	"state" text NOT NULL,
	"consent_epoch" integer DEFAULT 0 NOT NULL,
	"policy_version" text NOT NULL,
	"consent_version" text NOT NULL,
	"consented_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stats_consents_consent_id_unique" UNIQUE("consent_id")
);
--> statement-breakpoint
ALTER TABLE "stats_consents" ADD CONSTRAINT "stats_consents_device_id_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stats_consents_account_idx" ON "stats_consents" USING btree ("account_id");