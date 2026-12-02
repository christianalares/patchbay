CREATE TABLE "bot" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bot_connection_grant" (
	"bot_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"mode" text NOT NULL,
	"revision" text NOT NULL,
	"selections" jsonb NOT NULL,
	CONSTRAINT "bot_connection_grant_bot_id_connection_id_pk" PRIMARY KEY("bot_id","connection_id"),
	CONSTRAINT "bot_connection_grant_mode" CHECK ("bot_connection_grant"."mode" IN ('all', 'selected', 'read-only'))
);
--> statement-breakpoint
CREATE TABLE "bot_token" (
	"id" text PRIMARY KEY NOT NULL,
	"bot_id" text NOT NULL,
	"digest" text NOT NULL,
	"authority_epoch" text NOT NULL,
	"name" text NOT NULL,
	"created_at" bigint NOT NULL,
	"expires_at" bigint,
	"revoked_at" bigint,
	CONSTRAINT "bot_token_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
ALTER TABLE "bot" ADD CONSTRAINT "bot_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_connection_grant" ADD CONSTRAINT "bot_connection_grant_bot_id_bot_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bot"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_connection_grant" ADD CONSTRAINT "bot_connection_grant_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_token" ADD CONSTRAINT "bot_token_bot_id_bot_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bot"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bot_workspace" ON "bot" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "bot_connection_grant_connection" ON "bot_connection_grant" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "bot_token_bot" ON "bot_token" USING btree ("bot_id");