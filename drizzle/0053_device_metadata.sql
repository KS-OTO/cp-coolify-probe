-- 0053：设备型号与设备类型（产品裁定 2026-11-30）
--
-- 旧客户端可不传；新客户端在注册/心跳上报。类型枚举与
-- `src/db/schema/devices.ts` 的 DEVICE_TYPE_VALUES 保持一致。
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "device_model" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "device_type" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "devices_type_idx" ON "devices" USING btree ("device_type");--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "devices" ADD CONSTRAINT "devices_type_allowed"
    CHECK ("device_type" IS NULL OR "device_type" IN ('phone','tablet','tv','desktop','other'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
