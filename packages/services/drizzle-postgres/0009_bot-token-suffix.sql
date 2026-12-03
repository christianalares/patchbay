DELETE FROM "bot_token";--> statement-breakpoint
ALTER TABLE "bot_token" ADD COLUMN "suffix" text NOT NULL;
