CREATE TABLE `connection_update` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`connection_revision` integer NOT NULL,
	`authority_binding` text NOT NULL,
	`expires_at` integer NOT NULL,
	`encrypted` text NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `upstream_oauth_attempt` ADD `catalog_update_id` text;