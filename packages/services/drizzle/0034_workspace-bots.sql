CREATE TABLE `bot` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bot_workspace` ON `bot` (`workspace_id`);--> statement-breakpoint
CREATE TABLE `bot_connection_grant` (
	`bot_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`mode` text NOT NULL,
	`revision` text NOT NULL,
	`selections` text NOT NULL,
	PRIMARY KEY(`bot_id`, `connection_id`),
	FOREIGN KEY (`bot_id`) REFERENCES `bot`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bot_connection_grant_mode" CHECK("bot_connection_grant"."mode" IN ('all', 'selected', 'read-only'))
);
--> statement-breakpoint
CREATE INDEX `bot_connection_grant_connection` ON `bot_connection_grant` (`connection_id`);--> statement-breakpoint
CREATE TABLE `bot_token` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`digest` text NOT NULL,
	`authority_epoch` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`bot_id`) REFERENCES `bot`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bot_token_digest_unique` ON `bot_token` (`digest`);--> statement-breakpoint
CREATE INDEX `bot_token_bot` ON `bot_token` (`bot_id`);