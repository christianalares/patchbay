CREATE TABLE `collaborative_invitation` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text,
	`status` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`inviter_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `collaborative_organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`inviter_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `collaborative_invitation_organization` ON `collaborative_invitation` (`organization_id`);--> statement-breakpoint
CREATE INDEX `collaborative_invitation_email` ON `collaborative_invitation` (`email`);--> statement-breakpoint
CREATE TABLE `collaborative_member` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `collaborative_organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "collaborative_member_role" CHECK("collaborative_member"."role" IN ('owner', 'admin', 'member'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collaborative_organization_member` ON `collaborative_member` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `collaborative_member_user` ON `collaborative_member` (`user_id`);--> statement-breakpoint
CREATE TABLE `collaborative_organization` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`logo` text,
	`metadata` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collaborative_organization_slug_unique` ON `collaborative_organization` (`slug`);--> statement-breakpoint
CREATE TABLE `__new_workspace` (
	`id` text PRIMARY KEY NOT NULL,
	`personal_owner_id` text,
	`organization_id` text,
	FOREIGN KEY (`personal_owner_id`) REFERENCES `collaborative_user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `collaborative_organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "workspace_owner_kind" CHECK(("__new_workspace"."personal_owner_id" IS NULL) != ("__new_workspace"."organization_id" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_workspace` (`id`, `personal_owner_id`) SELECT `id`, `personal_owner_id` FROM `workspace`;--> statement-breakpoint
DROP TABLE `workspace`;--> statement-breakpoint
ALTER TABLE `__new_workspace` RENAME TO `workspace`;--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_personal_owner_id_unique` ON `workspace` (`personal_owner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_organization_id_unique` ON `workspace` (`organization_id`);--> statement-breakpoint
ALTER TABLE `collaborative_session` ADD `active_organization_id` text;
