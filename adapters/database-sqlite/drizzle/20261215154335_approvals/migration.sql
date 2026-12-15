CREATE TABLE `approval` (
	`id` text PRIMARY KEY,
	`requester` text NOT NULL,
	`call` text NOT NULL,
	`call_id` text,
	`project_id` text,
	`reason` text,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`decided_at` text,
	CONSTRAINT `fk_approval_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `approval_call` ON `approval` (`requester`,`call_id`);--> statement-breakpoint
CREATE INDEX `approval_status` ON `approval` (`status`,`created_at`);