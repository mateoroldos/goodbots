CREATE TABLE `channel_link` (
	`channel_id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`chat_id` text NOT NULL,
	`bot` text NOT NULL,
	`name` text NOT NULL,
	`agent_id` text,
	`thread_id` text,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_channel_link_thread_id_thread_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `thread`(`id`)
);
--> statement-breakpoint
CREATE TABLE `channel_message` (
	`channel_id` text NOT NULL,
	`key` text NOT NULL,
	`post_id` text NOT NULL,
	`message_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`thread_id` text,
	CONSTRAINT `channel_message_pk` PRIMARY KEY(`channel_id`, `key`),
	CONSTRAINT `fk_channel_message_channel_id_channel_link_channel_id_fk` FOREIGN KEY (`channel_id`) REFERENCES `channel_link`(`channel_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_channel_message_thread_id_thread_id_fk` FOREIGN KEY (`thread_id`) REFERENCES `thread`(`id`)
);
--> statement-breakpoint
CREATE TABLE `channel_told` (
	`channel_id` text NOT NULL,
	`topic` text NOT NULL,
	`status` text NOT NULL,
	`post_id` text,
	CONSTRAINT `channel_told_pk` PRIMARY KEY(`channel_id`, `topic`),
	CONSTRAINT `fk_channel_told_channel_id_channel_link_channel_id_fk` FOREIGN KEY (`channel_id`) REFERENCES `channel_link`(`channel_id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channel_message_message` ON `channel_message` (`message_id`);