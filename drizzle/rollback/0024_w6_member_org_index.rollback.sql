-- 0024_w6_member_org_index 回滚（纯索引删除，无数据影响）
DROP INDEX IF EXISTS "member_organization_id_idx";
