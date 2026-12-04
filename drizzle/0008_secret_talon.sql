CREATE TABLE "oauth_provider_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"external_role" text NOT NULL,
	"access" text DEFAULT 'allowed' NOT NULL,
	"mapped_role" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone,
	"inviter_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"metadata" jsonb,
	"parent_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'normal-user';--> statement-breakpoint
ALTER TABLE "oauth_providers" ALTER COLUMN "client_secret" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "active_organization_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "external_role" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "external_role_provider" text;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "is_builtin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_providers" ADD COLUMN "supports_roles" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_providers" ADD COLUMN "default_local_role" text;--> statement-breakpoint
ALTER TABLE "oauth_providers" ADD COLUMN "unique_fields" text[] DEFAULT '{"email"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_providers" ADD COLUMN "duplicate_policy" text DEFAULT 'reject' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_provider_roles" ADD CONSTRAINT "oauth_provider_roles_provider_id_oauth_providers_provider_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."oauth_providers"("provider_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_provider_roles_provider_id_external_role_index" ON "oauth_provider_roles" USING btree ("provider_id","external_role");--> statement-breakpoint
CREATE INDEX "invitation_organization_id_index" ON "invitation" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "invitation_email_index" ON "invitation" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "member_organization_id_user_id_index" ON "member" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "member_user_id_index" ON "member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "organization_parent_id_index" ON "organization" USING btree ("parent_id");--> statement-breakpoint
-- ============================================================
-- v2.2 数据变更（M1 角色目录种子 / M2 存量角色归一 / M3 存量提供方回填）
-- 幂等：重跑不报错（ON CONFLICT / 条件 UPDATE）
-- ============================================================

-- M1: 角色目录种子（预置角色：不可编辑不可删除，仅可禁用；admin 不可禁用）
INSERT INTO roles (id, name, description, permissions, is_builtin, enabled) VALUES
  ('builtin-role-admin', 'admin', '超级管理员（全权限）', '[]', true, true),
  ('builtin-role-normal-user', 'normal-user', '普通用户', '[]', true, true),
  ('builtin-role-paid-user', 'paid-user', '付费用户', '[]', true, true)
ON CONFLICT (name) DO NOTHING;

-- M2: 存量用户角色归一（v2.2 角色目录无 'user'）
UPDATE users SET role = 'normal-user' WHERE role = 'user';

-- M3: 存量 OAuth 提供方回填
-- 仅已知角色源（casdoor）启用角色管控（未配置规则默认拒绝，安全默认）
UPDATE oauth_providers SET supports_roles = true WHERE provider_id = 'casdoor' AND supports_roles = false;
-- 其余源保持无角色模式 + 默认角色（登录行为不变）
UPDATE oauth_providers SET default_local_role = 'normal-user' WHERE supports_roles = false AND default_local_role IS NULL;
--> statement-breakpoint
-- M1b: 存量 admin 角色行补齐内置标记（种子因 name 冲突跳过的场景，幂等）
UPDATE roles SET is_builtin = true WHERE name = 'admin' AND is_builtin = false;
