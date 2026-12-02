CREATE TABLE `collaborative_account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collaborative_provider_identity` ON `collaborative_account` (`provider_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `collaborative_account_user` ON `collaborative_account` (`user_id`);--> statement-breakpoint
CREATE TABLE `collaborative_mode` (
	`singleton` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`public_signup` integer DEFAULT false NOT NULL,
	CONSTRAINT "one_collaborative_mode" CHECK("collaborative_mode"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE `collaborative_session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`setup_continuation_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`setup_continuation_id`) REFERENCES `operator_setup_continuation`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collaborative_session_token_unique` ON `collaborative_session` (`token`);--> statement-breakpoint
CREATE INDEX `collaborative_session_user` ON `collaborative_session` (`user_id`);--> statement-breakpoint
CREATE TABLE `collaborative_user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collaborative_user_email_unique` ON `collaborative_user` (`email`);--> statement-breakpoint
CREATE TABLE `collaborative_verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `collaborative_verification_identifier` ON `collaborative_verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `installation_operator` (
	`singleton` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`user_id` text NOT NULL,
	`generation` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "one_installation_operator" CHECK("installation_operator"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE `operator_setup_continuation` (
	`id` text PRIMARY KEY NOT NULL,
	`browser_digest` text NOT NULL,
	`proof_digest` text NOT NULL,
	`generation` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `operator_setup_continuation_browser_digest_unique` ON `operator_setup_continuation` (`browser_digest`);--> statement-breakpoint
CREATE TABLE `operator_setup_proof` (
	`singleton` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`digest` text NOT NULL,
	`expires_at` integer NOT NULL,
	`generation` integer NOT NULL,
	CONSTRAINT "one_operator_setup_proof" CHECK("operator_setup_proof"."singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE `workspace` (
	`id` text PRIMARY KEY NOT NULL,
	`personal_owner_id` text NOT NULL,
	FOREIGN KEY (`personal_owner_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_personal_owner_id_unique` ON `workspace` (`personal_owner_id`);