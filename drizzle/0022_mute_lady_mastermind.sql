-- W6 schema-migrations 0022（A-16/A-56/A-57/A-58/A-59，2026-10-30）
-- 由 `bun run db:generate` 生成，W6 手工加固：expires_at 回填前置、metadata USING 显式转换、回滚说明。
-- 回滚脚本：drizzle/rollback/0022_w6_schema_align.rollback.sql（先备份，逆序执行；生产执行前必须 pg_dump）。
--
-- ①A-16：verifications.identifier 官方 field index:true；缺失时每次邮箱验证/密码重置/
--   magic-link 消费都顺序扫。EXPLAIN 验证（本地库迁移后；空/小表 planner 仍选 Seq Scan，
--   需 `SET enable_seqscan = off` 或灌入足量行后观察）：
--   EXPLAIN SELECT id FROM verifications WHERE identifier = 'x';
--   预期 "Index Scan using verifications_identifier_idx on verifications"（实测已获得）。
-- ②A-57：accounts.issuer 为 better-auth 1.7.0–1.7.2 遗留死列（1.7.3 移除核心定义；
--   1.7.14 get-tables 无此字段，schema-diff 标注「遗留」）。
-- ③A-58：users.phone/phone_verified 幽灵列删除（phone-number 插件未启用且命名不符）。
-- ④A-59：invitation.expires_at 收紧 NOT NULL——先回填 created_at + 48h（官方默认
--   invitationExpires 2 天），再 SET NOT NULL；回填幂等（仅命中 IS NULL 行）。
-- ⑤A-56：organization.metadata jsonb → text 对齐官方 type:"string"；USING metadata::text
--   保留原 JSON 文本表示（可逆：回滚 USING metadata::jsonb），消除字符串/对象两态。

ALTER TABLE "users" DROP CONSTRAINT "users_phone_unique";--> statement-breakpoint
UPDATE "invitation" SET "expires_at" = "created_at" + interval '48 hours' WHERE "expires_at" IS NULL;--> statement-breakpoint
ALTER TABLE "invitation" ALTER COLUMN "expires_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "metadata" SET DATA TYPE text USING "metadata"::text;--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
ALTER TABLE "accounts" DROP COLUMN "issuer";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "phone";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "phone_verified";
