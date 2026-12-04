CREATE TABLE "network_policies" (
	"policy_id" text PRIMARY KEY NOT NULL,
	"resolution_mode" text DEFAULT 'system' NOT NULL,
	"dns_mode" text,
	"upstreams" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"upstream_mode" text DEFAULT 'load_balance' NOT NULL,
	"timeout_ms" integer DEFAULT 5000 NOT NULL,
	"bootstrap_dns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fallback_upstreams" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cache_enabled" boolean DEFAULT true NOT NULL,
	"cache_size_mb" integer DEFAULT 16 NOT NULL,
	"cache_optimistic" boolean DEFAULT false NOT NULL,
	"cache_min_ttl" integer DEFAULT 0 NOT NULL,
	"cache_max_ttl" integer DEFAULT 86400 NOT NULL,
	"block_mode" text DEFAULT 'nxdomain' NOT NULL,
	"block_custom_ips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"blocked_ttl_seconds" integer DEFAULT 0 NOT NULL,
	"block_aaaa" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_device_id" text
);
--> statement-breakpoint
ALTER TABLE "network_policies" ADD CONSTRAINT "network_policies_policy_id_rule_sets_policy_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."rule_sets"("policy_id") ON DELETE cascade ON UPDATE no action;