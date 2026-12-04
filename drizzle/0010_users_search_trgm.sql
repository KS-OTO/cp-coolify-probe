-- 体验审查 P2-5：admin users 列表搜索 `%term%` ILIKE 无索引（最慢 15.2s）
-- pg_trgm GIN 索引覆盖子串匹配（name/email 中间匹配），提升列表搜索响应
-- 注（OCR-B4 实证）：本仓库执行环境（Supabase pooler，语句自动提交）支持
-- CREATE INDEX CONCURRENTLY；生产大表如需无锁重建，可改用并发模式。
-- 另：trgm 对 <3 字符搜索不加速（回落 seq scan），UI 层建议限制最短搜索长度。
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_users_name_trgm" ON "users" USING GIN (name gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_users_email_trgm" ON "users" USING GIN (email gin_trgm_ops);
