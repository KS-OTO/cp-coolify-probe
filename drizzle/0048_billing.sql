-- 0048：计费域（cp#181 P3）
--
-- 业务/订阅唯一外键 = users.id；payment_event 幂等；权益投影供业务区只读。
CREATE TABLE IF NOT EXISTS "subscription" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tier" text DEFAULT 'free' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "period_start" timestamp with time zone NOT NULL,
  "period_end" timestamp with time zone NOT NULL,
  "provider" text NOT NULL,
  "provider_subscription_id" text NOT NULL,
  "cancel_at_period_end" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_provider_subscription_uidx" ON "subscription" USING btree ("provider","provider_subscription_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_user_status_idx" ON "subscription" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_user_active_uidx" ON "subscription" USING btree ("user_id") WHERE "status" IN ('active','past_due');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payment_event" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "provider" text NOT NULL,
  "provider_event_id" text NOT NULL,
  "type" text NOT NULL,
  "amount" integer DEFAULT 0 NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "occurred_at" timestamp with time zone NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_event_provider_event_uidx" ON "payment_event" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_event_user_occurred_idx" ON "payment_event" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "entitlement_projection" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tier" text DEFAULT 'free' NOT NULL,
  "source" text DEFAULT 'default' NOT NULL,
  "valid_until" timestamp with time zone,
  "revision" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "entitlement_projection_tier_idx" ON "entitlement_projection" USING btree ("tier");
