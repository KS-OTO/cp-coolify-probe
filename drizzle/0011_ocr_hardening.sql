-- OCR 审查修缮（2026-08-13，0011）
-- ①M1b 补丁：三个预置角色名统一补 is_builtin（0008 仅补 admin；存量/自定义同名行
--    会绕过 UI 锁定，与 oRPC 名称兜底不一致）
UPDATE "roles" SET "is_builtin" = true WHERE "name" IN ('admin', 'normal-user', 'paid-user') AND "is_builtin" = false;
--> statement-breakpoint
-- ②邀请外键级联：邀请随邀请人注销失效（账号自删已启用，ON DELETE no action 会阻塞注销）
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_inviter_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- ③OAuth 角色同步热点索引（aggregateDiscoveredRoles 按 external_role_provider 过滤）
CREATE INDEX IF NOT EXISTS "idx_users_external_role_provider" ON "users" USING btree ("external_role_provider");
