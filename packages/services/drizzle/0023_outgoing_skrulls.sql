CREATE TABLE `upstream_oauth_app` (
	`app_id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL
);
