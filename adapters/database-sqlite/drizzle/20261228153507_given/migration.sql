ALTER TABLE `approval` ADD `read` text;--> statement-breakpoint
ALTER TABLE `approval` ADD `given` text;--> statement-breakpoint
ALTER TABLE `approval` DROP COLUMN `read_outside`;