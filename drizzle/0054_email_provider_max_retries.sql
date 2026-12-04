-- 0054：发信通道投递失败重试次数（0～5，0 表示不重试）
--
-- 与 `src/db/schema/email.ts` 的 `maxRetries` 保持一致：
-- 总尝试次数 = max_retries + 1。存量通道回填默认 5，保持既有行为。
ALTER TABLE "email_providers" ADD COLUMN IF NOT EXISTS "max_retries" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "email_providers" ADD CONSTRAINT "email_providers_max_retries_range"
    CHECK ("email_providers"."max_retries" BETWEEN 0 AND 5);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
