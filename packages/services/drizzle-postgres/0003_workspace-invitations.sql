CREATE TABLE "collaborative_invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"inviter_id" text NOT NULL,
	"initial_grants" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_invitation_consent" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"invitation_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"github_account_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workspace_invitation_consent_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
ALTER TABLE "collaborative_invitation" ADD CONSTRAINT "collaborative_invitation_organization_id_collaborative_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."collaborative_organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collaborative_invitation" ADD CONSTRAINT "collaborative_invitation_inviter_id_collaborative_user_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."collaborative_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_invitation_consent" ADD CONSTRAINT "workspace_invitation_consent_session_id_collaborative_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."collaborative_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_invitation_consent" ADD CONSTRAINT "workspace_invitation_consent_invitation_id_collaborative_invitation_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."collaborative_invitation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_invitation_consent" ADD CONSTRAINT "workspace_invitation_consent_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collaborative_invitation_organization" ON "collaborative_invitation" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "collaborative_invitation_email" ON "collaborative_invitation" USING btree ("email");