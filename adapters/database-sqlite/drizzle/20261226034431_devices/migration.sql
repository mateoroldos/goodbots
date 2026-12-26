CREATE TABLE `device` (
	`id` text PRIMARY KEY,
	`token_hash` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text NOT NULL
);
