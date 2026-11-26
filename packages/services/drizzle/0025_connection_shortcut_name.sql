ALTER TABLE `connection` ADD `shortcut_name` text;--> statement-breakpoint
UPDATE `connection` SET `shortcut_name` = patchbay_connection_shortcut_name_v1(`name`);--> statement-breakpoint
ALTER TABLE `connection` ALTER COLUMN `shortcut_name` SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `connection_shortcut_name_unique` ON `connection` (`shortcut_name`);
