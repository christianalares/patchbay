CREATE TABLE `access_group_grant` (
	`group_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`mode` text NOT NULL,
	PRIMARY KEY(`group_id`, `connection_id`),
	FOREIGN KEY (`group_id`) REFERENCES `access_group`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade
);
