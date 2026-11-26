CREATE TABLE `user_client_workspace_access` (
	`authorization_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`enabled` integer NOT NULL,
	PRIMARY KEY(`authorization_id`, `workspace_id`),
	FOREIGN KEY (`authorization_id`) REFERENCES `user_client_authorization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `user_client_authorization` ADD `auto_include_shared_workspaces` integer DEFAULT true NOT NULL;