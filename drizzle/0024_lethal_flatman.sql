-- W6 schema-migrations 0024（A-16 DoD-4 官方索引元数据对齐；2026-10-30）
-- 官方 member.organizationId 声明 index:true（better-auth/dist/plugins/organization/
-- organization.mjs:744-758）；`bunx auth@latest generate --adapter drizzle` 实测输出
-- 独立 `member_organizationId_idx`——仓库以同列 btree 索引对齐（ARCH-P2-3 原「唯一前缀
-- 覆盖可接受」升级为「与官方 generate 零 diff」）。organization.slug 不另加索引：
-- CLI generate 实测仅输出列级 .unique()（唯一约束自带索引），仓库同构。
-- 回滚脚本：drizzle/rollback/0024_w6_member_org_index.rollback.sql（DROP INDEX，无数据影响）。

CREATE INDEX "member_organization_id_idx" ON "member" USING btree ("organization_id");
