CREATE TABLE "oauth_providers" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret" text NOT NULL,
	"discovery_url" text,
	"authorization_url" text,
	"token_url" text,
	"userinfo_url" text,
	"scopes" text[] DEFAULT '{"{openid,profile,email}"}' NOT NULL,
	"pkce" boolean DEFAULT true NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"icon" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_providers_provider_id_unique" UNIQUE("provider_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_method" text;