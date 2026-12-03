DELETE FROM `bot_token`;--> statement-breakpoint
ALTER TABLE `bot_token` ADD `suffix` text NOT NULL;
