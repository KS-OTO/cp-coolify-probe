-- Rollback for 0026_little_wolverine.sql
-- Phase 2/4/5：审计增强列 + device_code + sms_providers + users 手机号列
-- 注意：回滚会丢弃审计新增列与手机号/设备/短信配置数据；仅在确认无消费方时执行。

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_phone_number_unique";
ALTER TABLE "users" DROP COLUMN IF EXISTS "phone_number_verified";
ALTER TABLE "users" DROP COLUMN IF EXISTS "phone_number";

ALTER TABLE "login_logs" DROP COLUMN IF EXISTS "source";
ALTER TABLE "login_logs" DROP COLUMN IF EXISTS "request_id";

ALTER TABLE "operation_logs" DROP COLUMN IF EXISTS "source";
ALTER TABLE "operation_logs" DROP COLUMN IF EXISTS "metadata";
ALTER TABLE "operation_logs" DROP COLUMN IF EXISTS "error_code";
ALTER TABLE "operation_logs" DROP COLUMN IF EXISTS "status";
ALTER TABLE "operation_logs" DROP COLUMN IF EXISTS "actor_role";
ALTER TABLE "operation_logs" DROP COLUMN IF EXISTS "request_id";

DROP TABLE IF EXISTS "device_code";
DROP TABLE IF EXISTS "sms_providers";
