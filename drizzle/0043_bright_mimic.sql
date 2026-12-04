-- 0043：v2.0 APP 业务域 schema 补全（内容运营三表 + 索引/约束修正）
--
-- 幂等性说明：本仓开发/预发库中 `announcements` / `banners` / `placements`
-- 已由早期手工 SQL 建出，而 drizzle 直到本版才把 `schema/content.ts` 纳入
-- 聚合入口，因此这里必须 `IF NOT EXISTS` + `duplicate_object` 兜底，
-- 才能在「已存在表」与「全新库」两种形态下都跑通。
-- drizzle 快照（0043_snapshot.json）记录的是迁移后的终态，与是否幂等无关。

CREATE TABLE IF NOT EXISTS "announcements" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"content_type" text NOT NULL,
	"content" text NOT NULL,
	"alert_variant" text,
	"is_pinned" boolean DEFAULT false NOT NULL,
	"channels" jsonb DEFAULT '["web","api"]'::jsonb NOT NULL,
	"visible_to_roles" jsonb,
	"is_active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "banners" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"placement_id" text NOT NULL,
	"image_url" text NOT NULL,
	"media_url" text,
	"media_type" text,
	"link_type" text DEFAULT 'none' NOT NULL,
	"link_value" text,
	"link_target" text DEFAULT '_self' NOT NULL,
	"channels" jsonb DEFAULT '["web","api"]'::jsonb NOT NULL,
	"visible_to_roles" jsonb,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "placements" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"channel" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"media_modes" text DEFAULT 'image' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- 索引重命名：旧名 -> 显式名（复合/独立），旧索引在部分库中存在，故 IF EXISTS。
DROP INDEX IF EXISTS "login_logs_user_id_index";--> statement-breakpoint
DROP INDEX IF EXISTS "login_logs_created_at_index";--> statement-breakpoint
DROP INDEX IF EXISTS "operation_logs_user_id_index";--> statement-breakpoint
DROP INDEX IF EXISTS "operation_logs_created_at_index";--> statement-breakpoint
DROP INDEX IF EXISTS "notifications_user_id_index";--> statement-breakpoint
-- scopes 默认值修正：历史默认是错误的单元素 `{"{openid,profile,email}"}`。
ALTER TABLE "oauth_providers" ALTER COLUMN "scopes" SET DEFAULT '{"openid","profile","email"}';--> statement-breakpoint
UPDATE "oauth_providers"
SET "scopes" = ARRAY['openid', 'profile', 'email']
WHERE "scopes" IS NULL OR "scopes" = ARRAY['{openid,profile,email}'];--> statement-breakpoint
-- 内容运营表外键（幂等：重复时忽略）
DO $$ BEGIN
	ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "banners" ADD CONSTRAINT "banners_placement_id_placements_id_fk" FOREIGN KEY ("placement_id") REFERENCES "public"."placements"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "banners" ADD CONSTRAINT "banners_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "announcements_active_pinned_created_idx" ON "announcements" USING btree ("is_active","is_pinned","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "banners_placement_active_window_idx" ON "banners" USING btree ("placement_id","is_active","starts_at","ends_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "placements_code_idx" ON "placements" USING btree ("code");--> statement-breakpoint
-- 组织树：parent_id 自引用外键（防环由应用层 + 移动前校验保证）+ 过滤索引。
DO $$ BEGIN
	ALTER TABLE "organizations" ADD CONSTRAINT "organizations_parent_id_organizations_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
-- 角色权限 JSONB 包含查询（`permissions @> '["x"]'`）走 GIN。
CREATE INDEX IF NOT EXISTS "roles_permissions_gin_idx" ON "roles" USING gin ("permissions");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organizations_parent_id_idx" ON "organizations" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_logs_user_created_idx" ON "login_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_logs_created_idx" ON "login_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "operation_logs_user_created_idx" ON "operation_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "operation_logs_created_idx" ON "operation_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_id_idx" ON "notifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_unread_idx" ON "notifications" USING btree ("user_id","is_read");--> statement-breakpoint
-- 枚举兜底：只允许 success / error（历史数据已核对无越界值）。
DO $$ BEGIN
	ALTER TABLE "login_logs" ADD CONSTRAINT "login_logs_result_check" CHECK ("login_logs"."result" in ('success', 'error'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "operation_logs" ADD CONSTRAINT "operation_logs_status_check" CHECK ("operation_logs"."status" in ('success', 'error'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
