CREATE TABLE `tool_call_outcome` (
	`id` text PRIMARY KEY NOT NULL,
	`started_at` integer NOT NULL,
	`group_id` text NOT NULL,
	`authorization_id` text NOT NULL,
	`connection_id` text,
	`tool_id` text,
	`outcome` text NOT NULL,
	`code` text,
	`duration_ms` integer NOT NULL,
	`may_have_executed` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tool_call_outcome_time` ON `tool_call_outcome` (`started_at`);