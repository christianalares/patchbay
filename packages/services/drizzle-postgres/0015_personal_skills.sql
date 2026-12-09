CREATE TABLE "personal_skill" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"revision" integer NOT NULL,
	"enabled" boolean NOT NULL,
	"files" jsonb NOT NULL,
	CONSTRAINT "personal_skill_revision" CHECK ("personal_skill"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "user_client_skill_access" (
	"authorization_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"access" text NOT NULL,
	CONSTRAINT "user_client_skill_access_authorization_id_workspace_id_pk" PRIMARY KEY("authorization_id","workspace_id"),
	CONSTRAINT "user_client_skill_access_level" CHECK ("user_client_skill_access"."access" IN ('read', 'write'))
);
--> statement-breakpoint
ALTER TABLE "personal_skill" ADD CONSTRAINT "personal_skill_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_client_skill_access" ADD CONSTRAINT "user_client_skill_access_authorization_id_user_client_authorization_id_fk" FOREIGN KEY ("authorization_id") REFERENCES "public"."user_client_authorization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_client_skill_access" ADD CONSTRAINT "user_client_skill_access_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "personal_skill_enabled_name" ON "personal_skill" USING btree ("workspace_id","name") WHERE "personal_skill"."enabled";--> statement-breakpoint
CREATE INDEX "personal_skill_catalog" ON "personal_skill" USING btree ("workspace_id","enabled","id");