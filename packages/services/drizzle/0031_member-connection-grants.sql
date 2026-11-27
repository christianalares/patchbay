CREATE TABLE `member_connection_grant` (
	`member_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`mode` text NOT NULL,
	`revision` text NOT NULL,
	`selections` text NOT NULL,
	PRIMARY KEY(`member_id`, `connection_id`),
	FOREIGN KEY (`member_id`) REFERENCES `collaborative_member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "member_connection_grant_mode" CHECK("member_connection_grant"."mode" IN ('all', 'selected', 'read-only'))
);
--> statement-breakpoint
CREATE INDEX `member_connection_grant_connection` ON `member_connection_grant` (`connection_id`);