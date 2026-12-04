-- W6 schema-migrations 0023（A-37 支撑，W7 admin-ops 写路径消费；2026-10-30）
-- 管理员建号/重置密码 → must_change_password=true；用户自助改密成功 → false。
-- 带 DB 默认值：better-auth 官方 insert 不带该列不受影响（validateSchema 恢复无 finding）。
-- 回滚脚本：drizzle/rollback/0023_w6_must_change_password.rollback.sql（DROP COLUMN，无数据依赖）。

ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;
