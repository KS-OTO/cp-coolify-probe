-- 0022_w6_schema_align 回滚（逆序执行；执行前必须 pg_dump 备份）
-- 数据说明：
-- - users.phone / users.phone_verified / accounts.issuer 为删除列，列值不可恢复
--   （phone 为幽灵列、issuer 为 1.7.0–1.7.2 遗留死列，正常业务无数据依赖；
--   如从备份恢复数据，用 pg_restore 单表拷贝，勿用本脚本承担数据回滚）。
-- - invitation.expires_at 回填值（created_at+48h）保留，仅放开约束。
-- - organization.metadata text → jsonb：要求现存值均为合法 JSON 文本或 NULL
--   （官方写路径 JSON.stringify 保证；若存在手写的非 JSON 文本先清洗，
--   或去掉 NULLIF 直查报错行）。

BEGIN;

ALTER TABLE "users" ADD COLUMN "phone_verified" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "phone" text;
ALTER TABLE "users" ADD CONSTRAINT "users_phone_unique" UNIQUE ("phone");
ALTER TABLE "accounts" ADD COLUMN "issuer" text;
DROP INDEX IF EXISTS "verifications_identifier_idx";
ALTER TABLE "organization" ALTER COLUMN "metadata" SET DATA TYPE jsonb USING NULLIF("metadata", '')::jsonb;
ALTER TABLE "invitation" ALTER COLUMN "expires_at" DROP NOT NULL;

COMMIT;
