CREATE TABLE `file` (
	`id` text PRIMARY KEY,
	`thread_id` text,
	`expired` integer,
	`name` text NOT NULL,
	`size` integer NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_file_thread_id_thread_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `thread`(`id`)
);
--> statement-breakpoint
CREATE INDEX `file_thread` ON `file` (`thread_id`,`id`);