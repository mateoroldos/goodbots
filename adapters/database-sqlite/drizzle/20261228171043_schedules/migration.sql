CREATE TABLE `schedule` (
	`id` text PRIMARY KEY,
	`agent_id` text NOT NULL,
	`project_id` text,
	`title` text NOT NULL,
	`ask` text NOT NULL,
	`origins` text,
	`when` text NOT NULL,
	`zone` text NOT NULL,
	`undo` text,
	`due_at` text,
	`ended_at` text,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_schedule_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE TABLE `schedule_run` (
	`id` text PRIMARY KEY,
	`schedule_id` text NOT NULL,
	`due_at` text NOT NULL,
	`by` text NOT NULL,
	`kind` text NOT NULL,
	`became` text NOT NULL,
	CONSTRAINT `fk_schedule_run_schedule_id_schedule_id_fk` FOREIGN KEY (`schedule_id`) REFERENCES `schedule`(`id`)
);
--> statement-breakpoint
CREATE INDEX `schedule_due` ON `schedule` (`due_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `schedule_run_date` ON `schedule_run` (`schedule_id`,`due_at`);--> statement-breakpoint
CREATE INDEX `schedule_run_kind` ON `schedule_run` (`kind`);