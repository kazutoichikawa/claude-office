CREATE TABLE `shelf_items` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "shelf_items_title_check" CHECK(length("shelf_items"."title") BETWEEN 1 AND 80),
	CONSTRAINT "shelf_items_url_check" CHECK(length("shelf_items"."url") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE INDEX `shelf_items_department_id_idx` ON `shelf_items` (`department_id`);--> statement-breakpoint
ALTER TABLE `products` DROP COLUMN `doc_path`;