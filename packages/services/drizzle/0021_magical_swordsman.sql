CREATE TABLE `restore_history` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`restored_at` integer NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `restore_state` (
	`singleton` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`value` text NOT NULL
);
