DROP INDEX `connection_shortcut_name_unique`;--> statement-breakpoint
ALTER TABLE `connection` ADD `workspace_id` text REFERENCES workspace(id);--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_connection_shortcut_name_unique` ON `connection` (`workspace_id`,`shortcut_name`) WHERE "connection"."workspace_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `connection_shortcut_name_unique` ON `connection` (`shortcut_name`) WHERE "connection"."workspace_id" is null;--> statement-breakpoint
ALTER TABLE `upstream_oauth_attempt` ADD `workspace_id` text REFERENCES workspace(id);