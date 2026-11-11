CREATE TABLE `connection` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`provider_name` text NOT NULL,
	`endpoint` text NOT NULL,
	`network` text NOT NULL,
	`allow_plaintext_credentials` integer NOT NULL,
	`protocol_version` text NOT NULL,
	`credential_type` text NOT NULL,
	`header_name` text,
	`encrypted_credential` text,
	`credential_generation` integer DEFAULT 1 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`target_revision` integer DEFAULT 1 NOT NULL
);
