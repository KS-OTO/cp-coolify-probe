-- 0047：身份收敛 contract（cp#181 P1.5）
--
-- 前置：0046 已把所有业务外键重映射到 users.id；app_accounts 不再被引用。
-- 本迁移删除两个冗余列与 app_accounts 本体。列名 account_id 的物理改名
-- 延后（当前 Drizzle 属性与 SQL 均使用 account_id，语义已为 users.id）；
-- 改名属于纯机械重构，单独 PR 执行以避免与本次语义切换混在一起。
DROP INDEX IF EXISTS "rule_entries_account_kind_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "policy_apply_records_account_idx";--> statement-breakpoint
ALTER TABLE "rule_entries" DROP COLUMN IF EXISTS "account_id";--> statement-breakpoint
ALTER TABLE "policy_apply_records" DROP COLUMN IF EXISTS "account_id";--> statement-breakpoint
DROP TABLE IF EXISTS "app_accounts";
