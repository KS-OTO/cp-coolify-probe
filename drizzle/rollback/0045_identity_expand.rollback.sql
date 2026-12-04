-- 0045 rollback：身份 expand
DROP TABLE IF EXISTS "user_admin_index";
ALTER TABLE "users" DROP COLUMN IF EXISTS "home_region";
ALTER TABLE "users" DROP COLUMN IF EXISTS "last_auth_at";
