-- 0056 回滚：恢复单账号启用模型
-- 先全表归一，避免库中已有第二条 enabled=true 时唯一索引创建失败
UPDATE "email_providers"
SET "enabled" = (
  "id" = (
    SELECT r."provider_id"
    FROM "email_gateway_routes" r
    WHERE r."gateway_id" = 'default'
    ORDER BY r."priority" ASC
    LIMIT 1
  )
);--> statement-breakpoint

DROP INDEX IF EXISTS "email_delivery_logs_source_source_id_created_idx";--> statement-breakpoint

ALTER TABLE "email_delivery_logs"
  DROP COLUMN IF EXISTS "duration_ms",
  DROP COLUMN IF EXISTS "provider_name_snapshot",
  DROP COLUMN IF EXISTS "attempt_no",
  DROP COLUMN IF EXISTS "priority",
  DROP COLUMN IF EXISTS "gateway_id";--> statement-breakpoint

ALTER TABLE "auth_email_events" DROP CONSTRAINT IF EXISTS "auth_email_events_route_attempts_nonnegative";--> statement-breakpoint

ALTER TABLE "auth_email_events"
  DROP COLUMN IF EXISTS "gateway_id",
  DROP COLUMN IF EXISTS "current_priority",
  DROP COLUMN IF EXISTS "route_attempts";--> statement-breakpoint

DROP TABLE IF EXISTS "email_gateway_usage_reservations";--> statement-breakpoint
DROP TABLE IF EXISTS "email_gateway_daily_usage";--> statement-breakpoint
DROP TABLE IF EXISTS "email_gateway_routes";--> statement-breakpoint
DROP TABLE IF EXISTS "email_gateways";--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "email_providers_enabled_singleton"
  ON "email_providers" ("enabled")
  WHERE "enabled" = true;
