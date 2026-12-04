-- OCR 审查修缮（2026-08-13，0012）
-- role_claim / duplicate_policy 受限枚举 DB 级约束（与 schema text enum 一致；
-- 直写 SQL/越权写入的非法值不再被 DAO 静默归一化）
ALTER TABLE "oauth_providers" ADD CONSTRAINT "oauth_providers_role_claim_check" CHECK ("role_claim" IN ('roles', 'type', 'none'));
--> statement-breakpoint
ALTER TABLE "oauth_providers" ADD CONSTRAINT "oauth_providers_duplicate_policy_check" CHECK ("duplicate_policy" IN ('reject'));
