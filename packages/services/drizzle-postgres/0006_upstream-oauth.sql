CREATE TABLE "upstream_oauth_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"connection_revision" integer NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"epoch" text NOT NULL,
	"status" text NOT NULL,
	"state_digest" text NOT NULL,
	"flow_digest" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"encrypted" text NOT NULL,
	CONSTRAINT "upstream_oauth_attempt_state_digest_unique" UNIQUE("state_digest")
);
--> statement-breakpoint
ALTER TABLE "upstream_oauth_attempt" ADD CONSTRAINT "upstream_oauth_attempt_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;