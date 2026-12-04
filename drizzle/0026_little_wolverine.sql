CREATE TABLE "sms_providers" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text DEFAULT 'aliyun' NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"endpoint" text DEFAULT 'dysmsapi.aliyuncs.com' NOT NULL,
	"method" text DEFAULT 'POST' NOT NULL,
	"auth_type" text DEFAULT 'access_key' NOT NULL,
	"access_key_id" text NOT NULL,
	"secret_encrypted" text NOT NULL,
	"sign_name" text NOT NULL,
	"template_code" text NOT NULL,
	"scenario" text DEFAULT 'verify' NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_providers_scenario_allowed" CHECK ("sms_providers"."scenario" IN ('login', 'verify', 'change-phone', 'reset')),
	CONSTRAINT "sms_providers_name_length" CHECK (char_length("sms_providers"."name") BETWEEN 1 AND 100),
	CONSTRAINT "sms_providers_endpoint_length" CHECK (char_length("sms_providers"."endpoint") BETWEEN 1 AND 253),
	CONSTRAINT "sms_providers_sign_name_length" CHECK (char_length("sms_providers"."sign_name") BETWEEN 1 AND 100),
	CONSTRAINT "sms_providers_template_code_length" CHECK (char_length("sms_providers"."template_code") BETWEEN 1 AND 100),
	CONSTRAINT "sms_providers_access_key_id_length" CHECK (char_length("sms_providers"."access_key_id") BETWEEN 1 AND 128),
	CONSTRAINT "sms_providers_secret_ciphertext_length" CHECK (char_length("sms_providers"."secret_encrypted") BETWEEN 1 AND 4096),
	CONSTRAINT "sms_providers_priority_range" CHECK ("sms_providers"."priority" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "device_code" (
	"id" text PRIMARY KEY NOT NULL,
	"device_code" text NOT NULL,
	"user_code" text NOT NULL,
	"user_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"last_polled_at" timestamp with time zone,
	"polling_interval" integer,
	"client_id" text,
	"scope" text
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone_number" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone_number_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "login_logs" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "login_logs" ADD COLUMN "source" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "operation_logs" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "operation_logs" ADD COLUMN "actor_role" text;--> statement-breakpoint
ALTER TABLE "operation_logs" ADD COLUMN "status" text DEFAULT 'success' NOT NULL;--> statement-breakpoint
ALTER TABLE "operation_logs" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "operation_logs" ADD COLUMN "metadata" jsonb;--> statement-breakpoint
ALTER TABLE "operation_logs" ADD COLUMN "source" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sms_providers_enabled_singleton" ON "sms_providers" USING btree ("enabled") WHERE "sms_providers"."enabled" = true;--> statement-breakpoint
CREATE INDEX "sms_providers_priority_idx" ON "sms_providers" USING btree ("priority");--> statement-breakpoint
CREATE UNIQUE INDEX "device_code_device_code_unique" ON "device_code" USING btree ("device_code");--> statement-breakpoint
CREATE UNIQUE INDEX "device_code_user_code_unique" ON "device_code" USING btree ("user_code");--> statement-breakpoint
CREATE INDEX "device_code_expires_at_idx" ON "device_code" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_number_unique" UNIQUE("phone_number");