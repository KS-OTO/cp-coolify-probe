-- 0023_w6_must_change_password 回滚：仅删列（布尔标记无回迁数据需求）
ALTER TABLE "users" DROP COLUMN IF EXISTS "must_change_password";
