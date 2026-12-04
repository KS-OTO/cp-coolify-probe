-- 0056：邮件网关（SMTP 账号池 + 优先级路由 + 每日额度）
--
-- 行为口径：
-- - 账号本身无启用态；勾选 = email_gateway_routes 存在一行
-- - 同网关内 priority 唯一（1~100，越小越先发）
-- - 每日额度按网关配置时区的自然日统计成功发送数
-- - 切换前重试次数迁移到路由行 max_retries
CREATE TABLE IF NOT EXISTS "email_gateways" (
  "id" text PRIMARY KEY,
  "timezone" text DEFAULT 'UTC' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "email_gateways_singleton" CHECK ("id" = 'default'),
  CONSTRAINT "email_gateways_timezone_length" CHECK (char_length("timezone") BETWEEN 1 AND 64)
);--> statement-breakpoint

INSERT INTO "email_gateways" ("id") VALUES ('default')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "email_gateway_routes" (
  "id" text PRIMARY KEY,
  "gateway_id" text NOT NULL REFERENCES "email_gateways"("id") ON DELETE CASCADE,
  "provider_id" text NOT NULL REFERENCES "email_providers"("id") ON DELETE RESTRICT,
  "priority" integer NOT NULL,
  "daily_limit" integer DEFAULT 300 NOT NULL,
  "max_retries" integer DEFAULT 5 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "email_gateway_routes_priority_range" CHECK ("priority" BETWEEN 1 AND 100),
  CONSTRAINT "email_gateway_routes_daily_limit_range" CHECK ("daily_limit" BETWEEN 1 AND 1000000),
  CONSTRAINT "email_gateway_routes_max_retries_range" CHECK ("max_retries" BETWEEN 0 AND 5)
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "email_gateway_routes_gateway_priority_unique"
  ON "email_gateway_routes" ("gateway_id", "priority");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_gateway_routes_gateway_provider_unique"
  ON "email_gateway_routes" ("gateway_id", "provider_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_gateway_routes_priority_idx"
  ON "email_gateway_routes" ("gateway_id", "priority");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "email_gateway_daily_usage" (
  "gateway_id" text NOT NULL REFERENCES "email_gateways"("id") ON DELETE CASCADE,
  "provider_id" text NOT NULL REFERENCES "email_providers"("id") ON DELETE CASCADE,
  "usage_date" date NOT NULL,
  "sent_count" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "email_gateway_daily_usage_pk" PRIMARY KEY ("gateway_id", "provider_id", "usage_date"),
  CONSTRAINT "email_gateway_daily_usage_sent_nonnegative" CHECK ("sent_count" >= 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "email_gateway_daily_usage_date_idx"
  ON "email_gateway_daily_usage" ("usage_date");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "email_gateway_usage_reservations" (
  "id" text PRIMARY KEY,
  "gateway_id" text NOT NULL,
  "provider_id" text NOT NULL,
  "usage_date" date NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "email_gateway_usage_reservations_usage_fk"
    FOREIGN KEY ("gateway_id", "provider_id", "usage_date")
    REFERENCES "email_gateway_daily_usage" ("gateway_id", "provider_id", "usage_date")
    ON DELETE CASCADE
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "email_gateway_usage_reservations_active_idx"
  ON "email_gateway_usage_reservations" ("gateway_id", "provider_id", "usage_date", "expires_at");--> statement-breakpoint

ALTER TABLE "auth_email_events"
  ADD COLUMN IF NOT EXISTS "route_attempts" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "current_priority" integer,
  ADD COLUMN IF NOT EXISTS "gateway_id" text REFERENCES "email_gateways"("id") ON DELETE SET NULL;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "auth_email_events" ADD CONSTRAINT "auth_email_events_route_attempts_nonnegative"
    CHECK ("route_attempts" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint

ALTER TABLE "email_delivery_logs"
  ADD COLUMN IF NOT EXISTS "gateway_id" text REFERENCES "email_gateways"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "priority" integer,
  ADD COLUMN IF NOT EXISTS "attempt_no" integer,
  ADD COLUMN IF NOT EXISTS "provider_name_snapshot" text,
  ADD COLUMN IF NOT EXISTS "duration_ms" integer;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "email_delivery_logs_source_source_id_created_idx"
  ON "email_delivery_logs" ("source", "source_id", "created_at");--> statement-breakpoint

-- 存量启用账号回填为 priority=1..N 路由（保留旧 max_retries）
INSERT INTO "email_gateway_routes"
  ("id", "gateway_id", "provider_id", "priority", "daily_limit", "max_retries")
SELECT
  'route_' || p."id",
  'default',
  p."id",
  row_number() OVER (ORDER BY p."created_at", p."id"),
  300,
  p."max_retries"
FROM "email_providers" p
WHERE p."enabled" = true
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- 旧“全局唯一启用”索引退出；enabled 列保留一个发布周期用于回滚
DROP INDEX IF EXISTS "email_providers_enabled_singleton";
