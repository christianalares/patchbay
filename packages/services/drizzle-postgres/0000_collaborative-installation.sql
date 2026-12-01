CREATE TABLE "collaborative_account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collaborative_mode" (
	"singleton" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"public_signup" boolean DEFAULT false NOT NULL,
	CONSTRAINT "one_collaborative_mode" CHECK ("collaborative_mode"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE "collaborative_organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"metadata" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "collaborative_organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "collaborative_session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"setup_continuation_id" text,
	"active_organization_id" text,
	CONSTRAINT "collaborative_session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "collaborative_user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean NOT NULL,
	"image" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "collaborative_user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "collaborative_verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installation" (
	"singleton" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"installation_id" text NOT NULL,
	"created_at" text NOT NULL,
	"key_verifier" text NOT NULL,
	"authority_epoch" text NOT NULL,
	"recovery_origin" text,
	CONSTRAINT "installation_installation_id_unique" UNIQUE("installation_id"),
	CONSTRAINT "one_installation" CHECK ("installation"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE "installation_operator" (
	"singleton" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"user_id" text NOT NULL,
	"generation" integer NOT NULL,
	CONSTRAINT "one_installation_operator" CHECK ("installation_operator"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE "operator_setup_continuation" (
	"id" text PRIMARY KEY NOT NULL,
	"browser_digest" text NOT NULL,
	"proof_digest" text NOT NULL,
	"generation" integer NOT NULL,
	CONSTRAINT "operator_setup_continuation_browser_digest_unique" UNIQUE("browser_digest")
);
--> statement-breakpoint
CREATE TABLE "operator_setup_proof" (
	"singleton" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"digest" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"generation" integer NOT NULL,
	CONSTRAINT "one_operator_setup_proof" CHECK ("operator_setup_proof"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE "owner_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"peer" text NOT NULL,
	"attempted_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace" (
	"id" text PRIMARY KEY NOT NULL,
	"personal_owner_id" text,
	"organization_id" text,
	"shortcut_prefix" text,
	CONSTRAINT "workspace_personal_owner_id_unique" UNIQUE("personal_owner_id"),
	CONSTRAINT "workspace_organization_id_unique" UNIQUE("organization_id"),
	CONSTRAINT "workspace_owner_kind" CHECK (("workspace"."personal_owner_id" IS NULL) != ("workspace"."organization_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "collaborative_account" ADD CONSTRAINT "collaborative_account_user_id_collaborative_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."collaborative_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collaborative_session" ADD CONSTRAINT "collaborative_session_user_id_collaborative_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."collaborative_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collaborative_session" ADD CONSTRAINT "collaborative_session_setup_continuation_id_operator_setup_continuation_id_fk" FOREIGN KEY ("setup_continuation_id") REFERENCES "public"."operator_setup_continuation"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installation_operator" ADD CONSTRAINT "installation_operator_user_id_collaborative_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."collaborative_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_personal_owner_id_collaborative_user_id_fk" FOREIGN KEY ("personal_owner_id") REFERENCES "public"."collaborative_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_organization_id_collaborative_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."collaborative_organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collaborative_provider_identity" ON "collaborative_account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "collaborative_account_user" ON "collaborative_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collaborative_session_user" ON "collaborative_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collaborative_verification_identifier" ON "collaborative_verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "owner_attempt_window" ON "owner_attempt" USING btree ("purpose","attempted_at");