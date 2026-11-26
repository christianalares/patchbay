CREATE TABLE `workspace_invitation_consent` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`invitation_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`github_account_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `collaborative_session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invitation_id`) REFERENCES `collaborative_invitation`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_invitation_consent_session_id_unique` ON `workspace_invitation_consent` (`session_id`);