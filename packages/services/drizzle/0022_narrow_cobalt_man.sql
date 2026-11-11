ALTER TABLE `connection` ADD `source_identity` text;--> statement-breakpoint
ALTER TABLE `connection` ADD `credential_scopes` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `connection_tool` ADD `credential_id` text;