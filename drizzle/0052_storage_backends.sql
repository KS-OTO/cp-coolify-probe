CREATE TABLE "storage_backends" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"region" text NOT NULL,
	"bucket" text NOT NULL,
	"access_key_id" text NOT NULL,
	"secret_encrypted" text NOT NULL,
	"public_base_url" text,
	"addressing" text DEFAULT 'auto' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_test_status" text,
	"last_test_message" text,
	"last_tested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storage_backends_provider_allowed" CHECK ("storage_backends"."provider" IN ('tencent-cos', 'aliyun-oss', 's3-compatible')),
	CONSTRAINT "storage_backends_addressing_allowed" CHECK ("storage_backends"."addressing" IN ('auto', 'virtual-hosted', 'path')),
	CONSTRAINT "storage_backends_test_status_allowed" CHECK ("storage_backends"."last_test_status" IS NULL OR "storage_backends"."last_test_status" IN ('success', 'failure')),
	CONSTRAINT "storage_backends_name_length" CHECK (char_length("storage_backends"."name") BETWEEN 1 AND 100),
	CONSTRAINT "storage_backends_endpoint_length" CHECK (char_length("storage_backends"."endpoint") BETWEEN 1 AND 512),
	CONSTRAINT "storage_backends_region_length" CHECK (char_length("storage_backends"."region") BETWEEN 1 AND 64),
	CONSTRAINT "storage_backends_bucket_length" CHECK (char_length("storage_backends"."bucket") BETWEEN 1 AND 128),
	CONSTRAINT "storage_backends_access_key_id_length" CHECK (char_length("storage_backends"."access_key_id") BETWEEN 1 AND 256),
	CONSTRAINT "storage_backends_secret_ciphertext_length" CHECK (char_length("storage_backends"."secret_encrypted") BETWEEN 1 AND 4096),
	CONSTRAINT "storage_backends_public_base_url_length" CHECK ("storage_backends"."public_base_url" IS NULL OR char_length("storage_backends"."public_base_url") BETWEEN 1 AND 512),
	CONSTRAINT "storage_backends_test_message_length" CHECK ("storage_backends"."last_test_message" IS NULL OR char_length("storage_backends"."last_test_message") <= 500)
);
--> statement-breakpoint
CREATE TABLE "storage_scope_routes" (
	"scope" text PRIMARY KEY NOT NULL,
	"backend_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storage_scope_routes_scope_allowed" CHECK ("storage_scope_routes"."scope" IN ('site-logo', 'avatar', 'document', 'diagnostics'))
);
--> statement-breakpoint
ALTER TABLE "storage_scope_routes" ADD CONSTRAINT "storage_scope_routes_backend_id_storage_backends_id_fk" FOREIGN KEY ("backend_id") REFERENCES "public"."storage_backends"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "storage_backends_name_uq" ON "storage_backends" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "storage_backends_target_uq" ON "storage_backends" USING btree ("endpoint","bucket");--> statement-breakpoint
CREATE INDEX "storage_backends_provider_idx" ON "storage_backends" USING btree ("provider");--> statement-breakpoint
CREATE INDEX "storage_backends_enabled_idx" ON "storage_backends" USING btree ("enabled");--> statement-breakpoint
CREATE INDEX "storage_scope_routes_backend_idx" ON "storage_scope_routes" USING btree ("backend_id");