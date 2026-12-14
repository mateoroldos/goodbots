CREATE TABLE `activity` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`project_id` text,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_activity_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE TABLE `message` (
	`id` text PRIMARY KEY,
	`thread_id` text NOT NULL,
	`author` text NOT NULL,
	`parts` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_message_thread_id_thread_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `thread`(`id`)
);
--> statement-breakpoint
CREATE TABLE `project` (
	`id` text PRIMARY KEY,
	`title` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `thread` (
	`id` text PRIMARY KEY,
	`agent_id` text NOT NULL,
	`project_id` text,
	`title` text NOT NULL,
	`created_at` text NOT NULL,
	`started_on` text,
	CONSTRAINT `fk_thread_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE INDEX `activity_project` ON `activity` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `message_thread` ON `message` (`thread_id`,`id`);--> statement-breakpoint
CREATE INDEX `thread_project` ON `thread` (`project_id`);