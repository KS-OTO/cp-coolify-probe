CREATE TABLE "announcements" (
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
CREATE TABLE "banners" (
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
CREATE TABLE "placements" (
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
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_placement_id_placements_id_fk" FOREIGN KEY ("placement_id") REFERENCES "public"."placements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banners" ADD CONSTRAINT "banners_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcements_active_pinned_created_idx" ON "announcements" USING btree ("is_active","is_pinned","created_at");--> statement-breakpoint
CREATE INDEX "banners_placement_active_window_idx" ON "banners" USING btree ("placement_id","is_active","starts_at","ends_at");--> statement-breakpoint
CREATE UNIQUE INDEX "placements_code_idx" ON "placements" USING btree ("code");--> statement-breakpoint
--> statement-breakpoint
-- 预置运营位 seed（需求文档 §5.1；幂等）
INSERT INTO "placements" ("id", "code", "name", "description", "channel", "width", "height", "media_modes", "is_active", "sort_order") VALUES
('pl_web_home_top', 'web_home_top', 'web_home_top', '公开首页顶部轮播', 'web', 1920, 600, 'image_video', true, 1),
('pl_app_home_banner', 'app_home_banner', 'app_home_banner', 'APP 首页轮播', 'api', 750, 350, 'image_video', true, 2),
('pl_app_center_banner', 'app_center_banner', 'app_center_banner', 'APP 内页运营位示例', 'api', 750, 240, 'image_video', true, 3)
ON CONFLICT ("id") DO NOTHING;