CREATE TABLE `catalog_state` (
	`singleton` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `connection_catalog` (
	`connection_id` text PRIMARY KEY NOT NULL,
	`snapshot` text NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade
);
