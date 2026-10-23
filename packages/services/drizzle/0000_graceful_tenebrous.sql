CREATE TABLE `installation` (
	`singleton` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`installation_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "one_installation" CHECK("installation"."singleton" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `installation_installation_id_unique` ON `installation` (`installation_id`);