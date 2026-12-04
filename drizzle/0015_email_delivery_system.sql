CREATE TABLE "auth_email_events" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text DEFAULT 'better_auth' NOT NULL,
	"scenario" text NOT NULL,
	"recipient_encrypted" text NOT NULL,
	"locale" text,
	"variables_encrypted" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "auth_email_events_scenario_allowed" CHECK ("auth_email_events"."scenario" IN ('email_verification', 'password_reset', 'change_email_confirmation', 'delete_account_verification', 'password_changed')),
	CONSTRAINT "auth_email_events_attempts_nonnegative" CHECK ("auth_email_events"."attempts" >= 0),
	CONSTRAINT "auth_email_events_state_consistent" CHECK (("auth_email_events"."status" = 'processing' AND "auth_email_events"."lease_expires_at" IS NOT NULL AND "auth_email_events"."sent_at" IS NULL) OR ("auth_email_events"."status" = 'sent' AND "auth_email_events"."lease_expires_at" IS NULL AND "auth_email_events"."sent_at" IS NOT NULL) OR ("auth_email_events"."status" IN ('pending', 'dead') AND "auth_email_events"."lease_expires_at" IS NULL AND "auth_email_events"."sent_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "email_delivery_events" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_delivery_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_id" text,
	"provider_id" text,
	"scenario" text NOT NULL,
	"recipient_hash" text NOT NULL,
	"status" text NOT NULL,
	"message_id" text,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_management_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"implemented" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_management_sources_enabled_requires_implemented" CHECK (NOT "email_management_sources"."enabled" OR "email_management_sources"."implemented")
);
--> statement-breakpoint
CREATE TABLE "email_providers" (
	"id" text PRIMARY KEY NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"port" integer NOT NULL,
	"secure" boolean NOT NULL,
	"username" text NOT NULL,
	"password_encrypted" text NOT NULL,
	"from_address" text NOT NULL,
	"from_name" text NOT NULL,
	"reply_to" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_providers_name_length" CHECK (char_length("email_providers"."name") BETWEEN 1 AND 100),
	CONSTRAINT "email_providers_host_length" CHECK (char_length("email_providers"."host") BETWEEN 1 AND 253),
	CONSTRAINT "email_providers_port_allowed" CHECK ("email_providers"."port" IN (25, 465, 587, 2525)),
	CONSTRAINT "email_providers_tls_matches_port" CHECK (("email_providers"."port" = 465 AND "email_providers"."secure") OR ("email_providers"."port" <> 465 AND NOT "email_providers"."secure")),
	CONSTRAINT "email_providers_username_length" CHECK (char_length("email_providers"."username") BETWEEN 1 AND 320),
	CONSTRAINT "email_providers_from_name_length" CHECK (char_length("email_providers"."from_name") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "email_scenarios" (
	"scenario_key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"active_template_id" text NOT NULL,
	"trigger_supported" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"scenario" text NOT NULL,
	"kind" text DEFAULT 'builtin' NOT NULL,
	"name" text NOT NULL,
	"component" text NOT NULL,
	"subject_zh_cn" text NOT NULL,
	"subject_zh_hk" text NOT NULL,
	"subject_en" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_templates_name_length" CHECK (char_length("email_templates"."name") BETWEEN 1 AND 100),
	CONSTRAINT "email_templates_subject_length" CHECK (char_length("email_templates"."subject_zh_cn") BETWEEN 1 AND 200 AND char_length("email_templates"."subject_zh_hk") BETWEEN 1 AND 200 AND char_length("email_templates"."subject_en") BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "email_delivery_logs" ADD CONSTRAINT "email_delivery_logs_provider_id_email_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."email_providers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_providers" ADD CONSTRAINT "email_providers_source_id_email_management_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."email_management_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_templates_id_scenario_unique" ON "email_templates" USING btree ("id","scenario");--> statement-breakpoint
ALTER TABLE "email_scenarios" ADD CONSTRAINT "email_scenarios_active_template_scenario_fk" FOREIGN KEY ("active_template_id","scenario_key") REFERENCES "public"."email_templates"("id","scenario") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_email_events_dispatch_idx" ON "auth_email_events" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "auth_email_events_lease_idx" ON "auth_email_events" USING btree ("status","lease_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "email_delivery_events_source_source_id_unique" ON "email_delivery_events" USING btree ("source","source_id");--> statement-breakpoint
CREATE INDEX "email_delivery_logs_created_at_idx" ON "email_delivery_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "email_delivery_logs_scenario_created_at_idx" ON "email_delivery_logs" USING btree ("scenario","created_at");--> statement-breakpoint
CREATE INDEX "email_delivery_logs_status_idx" ON "email_delivery_logs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "email_delivery_logs_provider_id_idx" ON "email_delivery_logs" USING btree ("provider_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_management_sources_enabled_singleton" ON "email_management_sources" USING btree ("enabled") WHERE "email_management_sources"."enabled" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "email_providers_enabled_singleton" ON "email_providers" USING btree ("enabled") WHERE "email_providers"."enabled" = true;--> statement-breakpoint
CREATE INDEX "email_providers_source_id_idx" ON "email_providers" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "email_scenarios_enabled_idx" ON "email_scenarios" USING btree ("enabled");--> statement-breakpoint
CREATE UNIQUE INDEX "email_templates_scenario_name_unique" ON "email_templates" USING btree ("scenario","name");--> statement-breakpoint
INSERT INTO "email_management_sources" ("id", "name", "implemented", "enabled") VALUES
	('better_auth', 'Better Auth', true, true),
	('casdoor', 'Casdoor', false, false);
--> statement-breakpoint
INSERT INTO "email_templates" ("id", "scenario", "kind", "name", "component", "subject_zh_cn", "subject_zh_hk", "subject_en") VALUES
	('email_tpl_verify_v1', 'email_verification', 'builtin', 'Account verification', 'EmailVerificationEmail', '验证您的 {appName} 邮箱', '驗證您的 {appName} 電郵', 'Verify your {appName} email'),
	('email_tpl_reset_v1', 'password_reset', 'builtin', 'Password reset', 'ResetPasswordEmail', '重置您的 {appName} 密码', '重設您的 {appName} 密碼', 'Reset your {appName} password'),
	('email_tpl_change_confirm_v1', 'change_email_confirmation', 'builtin', 'Change email confirmation', 'ChangeEmailConfirmationEmail', '确认更改您的 {appName} 邮箱', '確認變更您的 {appName} 電郵', 'Confirm your {appName} email change'),
	('email_tpl_delete_v1', 'delete_account_verification', 'builtin', 'Delete account verification', 'DeleteAccountVerificationEmail', '确认删除您的 {appName} 账户', '確認刪除您的 {appName} 帳戶', 'Confirm deletion of your {appName} account'),
	('email_tpl_password_changed_v1', 'password_changed', 'builtin', 'Password changed', 'PasswordChangedEmail', '您的 {appName} 密码已更改', '您的 {appName} 密碼已變更', 'Your {appName} password was changed'),
	('email_tpl_changed_v1', 'email_changed', 'builtin', 'Email changed', 'EmailChangedEmail', '您的 {appName} 邮箱已更改', '您的 {appName} 電郵已變更', 'Your {appName} email was changed'),
	('email_tpl_magic_v1', 'magic_link', 'builtin', 'Magic link', 'MagicLinkEmail', '登录您的 {appName} 账户', '登入您的 {appName} 帳戶', 'Sign in to your {appName} account'),
	('email_tpl_otp_v1', 'email_otp', 'builtin', 'Email OTP', 'OtpEmail', '您的 {appName} 验证码', '您的 {appName} 驗證碼', 'Your {appName} verification code'),
	('email_tpl_org_v1', 'organization_invitation', 'builtin', 'Organization invitation', 'OrganizationInvitationEmail', '您收到 {appName} 组织邀请', '您收到 {appName} 組織邀請', 'You are invited to an organization on {appName}'),
	('email_tpl_device_v1', 'new_device', 'builtin', 'New device', 'NewDeviceEmail', '检测到新的 {appName} 登录', '偵測到新的 {appName} 登入', 'New sign-in detected on {appName}');
--> statement-breakpoint
INSERT INTO "email_scenarios" ("scenario_key", "name", "enabled", "active_template_id", "trigger_supported") VALUES
	('email_verification', 'Account verification', true, 'email_tpl_verify_v1', true),
	('password_reset', 'Password reset', true, 'email_tpl_reset_v1', true),
	('change_email_confirmation', 'Change email confirmation', true, 'email_tpl_change_confirm_v1', true),
	('delete_account_verification', 'Delete account verification', true, 'email_tpl_delete_v1', true),
	('password_changed', 'Password changed', true, 'email_tpl_password_changed_v1', true),
	('email_changed', 'Email changed', false, 'email_tpl_changed_v1', false),
	('magic_link', 'Magic link', false, 'email_tpl_magic_v1', false),
	('email_otp', 'Email OTP', false, 'email_tpl_otp_v1', false),
	('organization_invitation', 'Organization invitation', false, 'email_tpl_org_v1', false),
	('new_device', 'New device', false, 'email_tpl_device_v1', false);
--> statement-breakpoint
DELETE FROM "system_settings" WHERE "key" IN ('email.from_name', 'email.from_address', 'email.footer_text');