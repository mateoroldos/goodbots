CREATE TABLE `memory` (
	`id` text PRIMARY KEY,
	`project_id` text,
	`text` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `fk_memory_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE TABLE `memory_version` (
	`id` text PRIMARY KEY,
	`memory_id` text NOT NULL,
	`project_id` text,
	`text` text NOT NULL,
	`author` text NOT NULL,
	`source` text,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_memory_version_memory_id_memory_id_fk` FOREIGN KEY (`memory_id`) REFERENCES `memory`(`id`),
	CONSTRAINT `fk_memory_version_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE INDEX `memory_project` ON `memory` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `memory_version_memory` ON `memory_version` (`memory_id`,`id`);