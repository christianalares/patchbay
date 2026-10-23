CREATE TABLE `management_credential` (
	`id` text PRIMARY KEY NOT NULL,
	`digest` text NOT NULL,
	`owner_id` text NOT NULL,
	`owner_generation` integer NOT NULL,
	`authority_epoch` text NOT NULL,
	`label` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	`last_used_at` integer
);
