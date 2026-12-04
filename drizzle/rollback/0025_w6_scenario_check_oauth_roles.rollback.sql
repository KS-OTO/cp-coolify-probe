-- 0025_w6_scenario_check_oauth_roles 回滚（2026-10-30）
-- ①scenario CHECK 回退为 7 值白名单（不再允许 email_changed 入队——先停 W1 通知钩子再回滚，
--   否则其 enqueue 将命中约束失败并走 observe 降级，不阻塞主流程）。
-- ②oauth_roles 放开 NOT NULL、移除空串默认；已回填的 '' 值保留（无法区分「原本 NULL」，
--   属 A-82 收紧的单向数据归一，回滚不承担还原语义）。

BEGIN;

ALTER TABLE "auth_email_events" DROP CONSTRAINT "auth_email_events_scenario_allowed";
ALTER TABLE "auth_email_events" ADD CONSTRAINT "auth_email_events_scenario_allowed" CHECK ("auth_email_events"."scenario" IN ('email_verification', 'password_reset', 'change_email_confirmation', 'delete_account_verification', 'password_changed', 'magic_link', 'organization_invitation'));
ALTER TABLE "users" ALTER COLUMN "oauth_roles" DROP NOT NULL;
ALTER TABLE "users" ALTER COLUMN "oauth_roles" DROP DEFAULT;

COMMIT;
