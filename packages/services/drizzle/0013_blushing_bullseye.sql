ALTER TABLE `connection_tool` ADD `owner_classification` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE `connection_tool` ADD `classification_fingerprint` text;--> statement-breakpoint
ALTER TABLE `connection_tool` ADD `classification_observation_revision` integer;--> statement-breakpoint
ALTER TABLE `connection_tool` ADD `classification_revision` integer DEFAULT 1 NOT NULL;