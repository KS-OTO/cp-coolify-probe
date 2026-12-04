ALTER TABLE "oauth_consent" DROP CONSTRAINT "oauth_consent_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "oauth_consent" ADD CONSTRAINT "oauth_consent_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;