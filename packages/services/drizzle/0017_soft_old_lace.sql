CREATE TABLE `upstream_oauth_attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`connection_revision` integer NOT NULL,
	`setup_generation` integer NOT NULL,
	`issuer` text NOT NULL,
	`app_id` text NOT NULL,
	`resource` text NOT NULL,
	`owner_id` text NOT NULL,
	`owner_generation` integer NOT NULL,
	`session_id` text NOT NULL,
	`authority_epoch` text NOT NULL,
	`state_digest` text NOT NULL,
	`flow_digest` text NOT NULL,
	`binding_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text NOT NULL,
	`encrypted` text NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `upstream_oauth_attempt_state_digest_unique` ON `upstream_oauth_attempt` (`state_digest`);--> statement-breakpoint
CREATE TABLE `upstream_oauth_setup` (
	`connection_id` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`issuer` text NOT NULL,
	`app_id` text NOT NULL,
	`resource` text NOT NULL,
	`encrypted` text NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connection`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `connection` ADD `credential_revision` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `connection` ADD `oauth_refresh_pending` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `connection` ADD `oauth_binding` text;