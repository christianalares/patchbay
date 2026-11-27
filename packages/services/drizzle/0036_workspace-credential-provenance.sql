ALTER TABLE `connection` ADD `workspace_credential_provenance` text;--> statement-breakpoint
ALTER TABLE `connection` ADD `workspace_credential_paused` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `upstream_oauth_attempt` ADD `credential_generation` integer;