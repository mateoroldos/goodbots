CREATE TABLE `passkey` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`host` text NOT NULL,
	`credential_id` text NOT NULL UNIQUE,
	`public_key` text NOT NULL,
	`uses` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `device` ADD `passkey_id` text REFERENCES passkey(id) ON DELETE CASCADE;