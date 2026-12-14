CREATE TABLE `turn` (
	`id` text PRIMARY KEY,
	`thread_id` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`failure` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `fk_turn_thread_id_thread_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `thread`(`id`)
);
--> statement-breakpoint
CREATE INDEX `turn_thread` ON `turn` (`thread_id`,`id`);--> statement-breakpoint
CREATE INDEX `turn_status` ON `turn` (`status`);