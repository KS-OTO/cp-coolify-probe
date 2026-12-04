-- 0051：订阅取消 outbox（billing worker 消费）
CREATE TABLE IF NOT EXISTS "subscription_cancel_job" (
  "id" text PRIMARY KEY NOT NULL,
  "subscription_id" text NOT NULL REFERENCES "subscription"("id") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "provider_subscription_id" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_error" text,
  "claimed_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_cancel_job_subscription_uidx"
  ON "subscription_cancel_job" USING btree ("subscription_id")
  WHERE "status" IN ('pending','processing');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_cancel_job_due_idx"
  ON "subscription_cancel_job" USING btree ("status","next_attempt_at");
