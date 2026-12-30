CREATE TABLE `link` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`origins` text,
	`changed_in` text,
	`created_at` text NOT NULL,
	`removed_at` text,
	CONSTRAINT `fk_link_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE INDEX `link_project` ON `link` (`project_id`,`id`);