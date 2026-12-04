-- 0049：身份撤销短名单（cp#181 P2）
--
-- auth 进程唯一写者；业务区 30s 增量拉取进内存，用于 ≤60s 封禁传播。
CREATE TABLE IF NOT EXISTS "identity_revocations" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "revoked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "identity_revocations_revoked_at_idx" ON "identity_revocations" USING btree ("revoked_at");
