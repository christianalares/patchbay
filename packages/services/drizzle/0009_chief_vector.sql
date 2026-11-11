CREATE TABLE `client_authorization` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`generation` integer NOT NULL,
	`epoch` text NOT NULL,
	`client_id` text NOT NULL,
	`resource` text NOT NULL,
	`label` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE TABLE `consumer_attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`purpose` text NOT NULL,
	`peer` text NOT NULL,
	`group_id` text,
	`attempted_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `consumer_attempt_window` ON `consumer_attempt` (`purpose`,`attempted_at`);--> statement-breakpoint
CREATE TABLE `consumer_enrollment` (
	`group_id` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`epoch` text NOT NULL,
	`digest` text NOT NULL,
	`encrypted_password` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `access_group`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `consumer_record` (
	`id` text PRIMARY KEY NOT NULL,
	`model` text NOT NULL,
	`payload` text NOT NULL,
	`expires_at` integer,
	`consumed_at` integer,
	`grant_id` text,
	`uid` text
);
--> statement-breakpoint
CREATE INDEX `consumer_record_grant` ON `consumer_record` (`grant_id`);--> statement-breakpoint
CREATE INDEX `consumer_record_uid` ON `consumer_record` (`model`,`uid`);