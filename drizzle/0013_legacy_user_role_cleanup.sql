-- OCR-B2：v2.1 遗留 'user' 目录行清理（幂等——无任何引用时删除）
-- 0008 M2 仅归一 users.role；若升级库 roles 表残留 'user' 行（0000 种子默认），
-- 角色列表会显示陈旧项。删除前确认三处引用（users.role / oauth_provider_roles.mapped_role /
-- oauth_providers.default_local_role）均为零，保持幂等。
DELETE FROM "roles"
WHERE "name" = 'user'
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE "role" = 'user')
  AND NOT EXISTS (SELECT 1 FROM "oauth_provider_roles" WHERE "mapped_role" = 'user')
  AND NOT EXISTS (SELECT 1 FROM "oauth_providers" WHERE "default_local_role" = 'user');
