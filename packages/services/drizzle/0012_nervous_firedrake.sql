CREATE TABLE `tool_policy` (
	`group_id` text NOT NULL,
	`tool_id` text NOT NULL,
	`blocked` integer DEFAULT false NOT NULL,
	`selected_fingerprint` text,
	`selected_revision` integer,
	PRIMARY KEY(`group_id`, `tool_id`),
	FOREIGN KEY (`group_id`) REFERENCES `access_group`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tool_id`) REFERENCES `connection_tool`(`id`) ON UPDATE no action ON DELETE cascade
);
