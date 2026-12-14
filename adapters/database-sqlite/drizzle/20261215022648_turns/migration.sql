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
CREATE INDEX `turn_status` ON `turn` (`status`);--> statement-breakpoint
-- Written by hand: SQLite cannot add a NOT NULL column, so `message` is rebuilt.
-- Each message you sent before turns existed gets a done turn with the same UUIDv7, so the turn sorts with it;
-- each agent message joins the turn of the last message you sent before it.
INSERT INTO `turn` (`id`, `thread_id`, `trigger`, `status`, `created_at`, `updated_at`)
SELECT 'trn_' || substr(`id`, 5), `thread_id`, '{"_tag":"You"}', 'done', `created_at`, `created_at`
FROM `message`
WHERE json_extract(`author`, '$._tag') = 'You';--> statement-breakpoint
CREATE TABLE `__new_message` (
	`id` text PRIMARY KEY,
	`thread_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`author` text NOT NULL,
	`parts` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_message_thread_id_thread_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `thread`(`id`),
	CONSTRAINT `fk_message_turn_id_turn_id_fk` FOREIGN KEY (`turn_id`) REFERENCES `turn`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_message` (`id`, `thread_id`, `turn_id`, `author`, `parts`, `created_at`)
SELECT `m`.`id`, `m`.`thread_id`,
	(SELECT 'trn_' || substr(`y`.`id`, 5) FROM `message` `y`
	 WHERE `y`.`thread_id` = `m`.`thread_id` AND json_extract(`y`.`author`, '$._tag') = 'You' AND `y`.`id` <= `m`.`id`
	 ORDER BY `y`.`id` DESC LIMIT 1),
	`m`.`author`, `m`.`parts`, `m`.`created_at`
FROM `message` `m`;--> statement-breakpoint
DROP TABLE `message`;--> statement-breakpoint
ALTER TABLE `__new_message` RENAME TO `message`;--> statement-breakpoint
CREATE INDEX `message_thread` ON `message` (`thread_id`,`id`);
