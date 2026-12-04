-- W6 schema-migrations 0025（W1 批准 2026-10-30：改邮箱通知 + A-82 安全不变量）
-- ①auth_email_events.scenario CHECK 扩 `email_changed`（W1 user.update.before 双邮箱
--   通知入队；此前 DB 拒绝该 scenario、钩子按「observe 降级」兜底，本迁移后转正。
--   W2 domain TS 白名单 authEmailEventScenarioValues 已含该值，schema 数组与守护测试见
--   src/db/schema/email.ts `authEmailEventScenarioAllowedValues`）。
-- ②A-82：`users.oauth_roles`（HMAC 签名角色载荷）收紧 NOT NULL + 空串默认——普通写路径
--   不可置空。先回填存量 NULL 再收紧（better-auth 缺键创建走列 default；显式 null 是唯一
--   破口且官方不回填未知 additionalField，W1 已核相容性）。
-- 回滚脚本：drizzle/rollback/0025_w6_scenario_check_oauth_roles.rollback.sql
--   （CHECK 回退 7 值白名单——剔除 email_changed；oauth_roles 放开 NOT NULL 并去默认值）。

ALTER TABLE "auth_email_events" DROP CONSTRAINT "auth_email_events_scenario_allowed";--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "oauth_roles" SET DEFAULT '';--> statement-breakpoint
UPDATE "users" SET "oauth_roles" = '' WHERE "oauth_roles" IS NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "oauth_roles" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_email_events" ADD CONSTRAINT "auth_email_events_scenario_allowed" CHECK ("auth_email_events"."scenario" IN ('email_verification', 'password_reset', 'change_email_confirmation', 'delete_account_verification', 'password_changed', 'magic_link', 'organization_invitation', 'email_changed'));
