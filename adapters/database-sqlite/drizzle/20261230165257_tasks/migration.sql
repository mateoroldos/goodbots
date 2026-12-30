CREATE TABLE `task` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`title` text NOT NULL,
	`origins` text,
	`stage` text NOT NULL,
	`moved_at` text NOT NULL,
	`undo` text,
	`created_at` text NOT NULL,
	`removed_at` text,
	CONSTRAINT `fk_task_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE INDEX `task_project` ON `task` (`project_id`,`id`);