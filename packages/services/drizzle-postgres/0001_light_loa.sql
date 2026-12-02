CREATE TABLE "collaborative_member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "collaborative_member_role" CHECK ("collaborative_member"."role" IN ('owner', 'admin', 'member'))
);
--> statement-breakpoint
CREATE TABLE "connection" (
	"adapter" text DEFAULT 'remote-mcp' NOT NULL,
	"security_scheme" text DEFAULT '' NOT NULL,
	"security_selections" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"openapi_document" text,
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"name" text NOT NULL,
	"shortcut_name" text NOT NULL,
	"provider_name" text NOT NULL,
	"endpoint" text NOT NULL,
	"network" text NOT NULL,
	"allow_plaintext_credentials" boolean NOT NULL,
	"protocol_version" text NOT NULL,
	"credential_type" text NOT NULL,
	"credential_status" text DEFAULT 'ready' NOT NULL,
	"header_name" text,
	"encrypted_credential" text,
	"workspace_credential_provenance" jsonb,
	"workspace_credential_paused" boolean DEFAULT false NOT NULL,
	"credential_generation" integer DEFAULT 1 NOT NULL,
	"credential_revision" integer DEFAULT 1 NOT NULL,
	"oauth_refresh_pending" boolean DEFAULT false NOT NULL,
	"oauth_binding" jsonb,
	"revision" integer DEFAULT 1 NOT NULL,
	"target_revision" integer DEFAULT 1 NOT NULL,
	"source_identity" text,
	"credential_scopes" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connection_tool" (
	"credential_id" text,
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"name" text NOT NULL,
	"available" boolean NOT NULL,
	"fingerprint" text,
	"reason" text,
	"definition" text,
	"observation_revision" integer DEFAULT 1 NOT NULL,
	"owner_classification" text DEFAULT 'unknown' NOT NULL,
	"classification_fingerprint" text,
	"classification_observation_revision" integer,
	"classification_revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consumer_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"peer" text NOT NULL,
	"group_id" text,
	"attempted_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consumer_record" (
	"id" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"payload" text NOT NULL,
	"expires_at" bigint,
	"consumed_at" bigint,
	"grant_id" text,
	"uid" text
);
--> statement-breakpoint
CREATE TABLE "member_connection_grant" (
	"member_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"mode" text NOT NULL,
	"revision" text NOT NULL,
	"selections" jsonb NOT NULL,
	CONSTRAINT "member_connection_grant_member_id_connection_id_pk" PRIMARY KEY("member_id","connection_id"),
	CONSTRAINT "member_connection_grant_mode" CHECK ("member_connection_grant"."mode" IN ('all', 'selected', 'read-only'))
);
--> statement-breakpoint
CREATE TABLE "user_client_authorization" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"resource" text NOT NULL,
	"epoch" text NOT NULL,
	"label" text NOT NULL,
	"created_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL,
	"revoked_at" bigint,
	"auto_include_shared_workspaces" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_client_workspace_access" (
	"authorization_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "user_client_workspace_access_authorization_id_workspace_id_pk" PRIMARY KEY("authorization_id","workspace_id")
);
--> statement-breakpoint
ALTER TABLE "collaborative_member" ADD CONSTRAINT "collaborative_member_organization_id_collaborative_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."collaborative_organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collaborative_member" ADD CONSTRAINT "collaborative_member_user_id_collaborative_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."collaborative_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_tool" ADD CONSTRAINT "connection_tool_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_connection_grant" ADD CONSTRAINT "member_connection_grant_member_id_collaborative_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."collaborative_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_connection_grant" ADD CONSTRAINT "member_connection_grant_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_client_authorization" ADD CONSTRAINT "user_client_authorization_user_id_collaborative_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."collaborative_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_client_workspace_access" ADD CONSTRAINT "user_client_workspace_access_authorization_id_user_client_authorization_id_fk" FOREIGN KEY ("authorization_id") REFERENCES "public"."user_client_authorization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_client_workspace_access" ADD CONSTRAINT "user_client_workspace_access_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collaborative_organization_member" ON "collaborative_member" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "collaborative_member_user" ON "collaborative_member" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_shortcut_name_unique" ON "connection" USING btree ("shortcut_name") WHERE "connection"."workspace_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_connection_shortcut_name_unique" ON "connection" USING btree ("workspace_id","shortcut_name") WHERE "connection"."workspace_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "shared_connection_shortcut_name_unique" ON "connection" USING btree ("shortcut_name") WHERE "connection"."workspace_id" is not null and "connection"."shortcut_name" not like 'pbc-personal-%';--> statement-breakpoint
CREATE INDEX "consumer_attempt_window" ON "consumer_attempt" USING btree ("purpose","attempted_at");--> statement-breakpoint
CREATE INDEX "consumer_record_grant" ON "consumer_record" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "consumer_record_uid" ON "consumer_record" USING btree ("model","uid");--> statement-breakpoint
CREATE INDEX "member_connection_grant_connection" ON "member_connection_grant" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "user_client_authorization_user" ON "user_client_authorization" USING btree ("user_id");