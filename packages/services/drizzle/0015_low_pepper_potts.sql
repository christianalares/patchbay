ALTER TABLE `connection` ADD `adapter` text DEFAULT 'remote-mcp' NOT NULL;--> statement-breakpoint
ALTER TABLE `connection` ADD `security_scheme` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `connection` ADD `openapi_document` text;