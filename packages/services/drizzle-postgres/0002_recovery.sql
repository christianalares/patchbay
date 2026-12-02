CREATE TABLE "restore_history" (
	"id" text PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"restored_at" bigint NOT NULL,
	"epoch" text NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "restore_state" (
	"singleton" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"value" jsonb NOT NULL,
	CONSTRAINT "one_restore_state" CHECK ("restore_state"."singleton" = 1)
);
