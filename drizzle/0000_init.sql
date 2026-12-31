CREATE TABLE `departments` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`grid_col` integer NOT NULL,
	`grid_row` integer NOT NULL,
	`scenario_id` text NOT NULL,
	`claude_project_url` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "departments_name_check" CHECK(length("departments"."name") BETWEEN 1 AND 20),
	CONSTRAINT "departments_grid_col_check" CHECK("departments"."grid_col" >= 0),
	CONSTRAINT "departments_grid_row_check" CHECK("departments"."grid_row" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `departments_grid_col_grid_row_key` ON `departments` (`grid_col`,`grid_row`);--> statement-breakpoint
CREATE UNIQUE INDEX `departments_claude_project_url_key` ON `departments` (`claude_project_url`);--> statement-breakpoint
CREATE TABLE `dismissed_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `flow_edges` (
	`from_session_id` text NOT NULL,
	`to_session_id` text NOT NULL,
	PRIMARY KEY(`from_session_id`, `to_session_id`),
	FOREIGN KEY (`from_session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "flow_edges_no_self_loop" CHECK("flow_edges"."from_session_id" <> "flow_edges"."to_session_id")
);
--> statement-breakpoint
CREATE INDEX `flow_edges_to_session_id_idx` ON `flow_edges` (`to_session_id`);--> statement-breakpoint
CREATE TABLE `flow_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`session_id` text NOT NULL,
	`skill` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`parent_run_id` text,
	`output_dir` text,
	`result_text` text,
	`error` text,
	`prompt` text,
	`approval_token` text,
	`permission_denials` text DEFAULT '[]' NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "flow_runs_trigger_check" CHECK("flow_runs"."trigger" IN ('manual', 'detected', 'flow', 'webhook')),
	CONSTRAINT "flow_runs_status_check" CHECK("flow_runs"."status" IN ('waiting', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `flow_runs_department_id_started_at_idx` ON `flow_runs` (`department_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `flow_runs_approval_token_key` ON `flow_runs` (`approval_token`);--> statement-breakpoint
CREATE TABLE `flow_steps` (
	`session_id` text PRIMARY KEY NOT NULL,
	`skill` text NOT NULL,
	`args` text DEFAULT '' NOT NULL,
	`webhook_token` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flow_steps_webhook_token_key` ON `flow_steps` (`webhook_token`);--> statement-breakpoint
CREATE TABLE `product_costs` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`item` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "product_costs_item_check" CHECK(length("product_costs"."item") BETWEEN 1 AND 40),
	CONSTRAINT "product_costs_amount_check" CHECK("product_costs"."amount" >= 0)
);
--> statement-breakpoint
CREATE INDEX `product_costs_product_id_idx` ON `product_costs` (`product_id`);--> statement-breakpoint
CREATE TABLE `product_sales` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`item` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "product_sales_item_check" CHECK(length("product_sales"."item") BETWEEN 1 AND 40),
	CONSTRAINT "product_sales_amount_check" CHECK("product_sales"."amount" >= 0)
);
--> statement-breakpoint
CREATE INDEX `product_sales_product_id_idx` ON `product_sales` (`product_id`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`name` text NOT NULL,
	`icon` text DEFAULT '📦' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`target_revenue` integer DEFAULT 0 NOT NULL,
	`url` text,
	`doc_path` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "products_name_check" CHECK(length("products"."name") BETWEEN 1 AND 40),
	CONSTRAINT "products_description_check" CHECK(length("products"."description") <= 5000),
	CONSTRAINT "products_target_revenue_check" CHECK("products"."target_revenue" >= 0)
);
--> statement-breakpoint
CREATE INDEX `products_department_id_idx` ON `products` (`department_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_department_id_name_key` ON `products` (`department_id`,`name`);--> statement-breakpoint
CREATE TABLE `scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`request` text NOT NULL,
	`steps` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`color` text NOT NULL,
	`department_id` text,
	`auto_title` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'idle' NOT NULL,
	`url` text,
	`last_hook_at` integer,
	`claude_desktop_session_id` text,
	`claude_code_session_id` text,
	`kind` text,
	`link_token` text,
	`claude_code_cwd` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "sessions_kind_check" CHECK("sessions"."kind" IS NULL OR "sessions"."kind" IN ('code', 'chat', 'cowork')),
	CONSTRAINT "sessions_title_check" CHECK(length("sessions"."title") BETWEEN 1 AND 20),
	CONSTRAINT "sessions_status_check" CHECK("sessions"."status" IN ('idle', 'processing', 'awaiting_approval', 'awaiting_input'))
);
--> statement-breakpoint
CREATE INDEX `sessions_department_id_idx` ON `sessions` (`department_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_url_key` ON `sessions` (`url`);--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_claude_code_session_id_key` ON `sessions` (`claude_code_session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_link_token_key` ON `sessions` (`link_token`);--> statement-breakpoint
CREATE TABLE `task_files` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`name` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_files_task_id_idx` ON `task_files` (`task_id`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`kind` text DEFAULT 'build' NOT NULL,
	`status` text DEFAULT 'todo' NOT NULL,
	`start_date` text,
	`end_date` text,
	`ref_url` text DEFAULT '' NOT NULL,
	`meeting` text DEFAULT '' NOT NULL,
	`minutes` integer,
	`steps` text DEFAULT '' NOT NULL,
	`session_id` text,
	`steps_asked_at` integer,
	`steps_ready` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tasks_title_check" CHECK(length("tasks"."title") BETWEEN 1 AND 80),
	CONSTRAINT "tasks_steps_check" CHECK(length("tasks"."steps") <= 5000),
	CONSTRAINT "tasks_meeting_check" CHECK(length("tasks"."meeting") <= 100),
	CONSTRAINT "tasks_ref_url_check" CHECK(length("tasks"."ref_url") <= 2000),
	CONSTRAINT "tasks_minutes_check" CHECK("tasks"."minutes" BETWEEN 1 AND 100000),
	CONSTRAINT "tasks_kind_check" CHECK("tasks"."kind" IN ('research', 'work', 'build')),
	CONSTRAINT "tasks_status_check" CHECK("tasks"."status" IN ('todo', 'doing', 'review', 'done')),
	CONSTRAINT "tasks_dates_check" CHECK(("tasks"."start_date" IS NULL) = ("tasks"."end_date" IS NULL) AND ("tasks"."start_date" IS NULL OR "tasks"."start_date" <= "tasks"."end_date"))
);
--> statement-breakpoint
CREATE INDEX `tasks_session_id_idx` ON `tasks` (`session_id`);--> statement-breakpoint
CREATE TABLE `ticket_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`site_url` text NOT NULL,
	`cloud_id` text NOT NULL,
	`space_id` text NOT NULL,
	`space_key` text NOT NULL,
	`account_email` text NOT NULL,
	`account_id` text NOT NULL,
	`issue_type_id` text NOT NULL,
	`start_date_field_id` text,
	`status_map` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ticket_connections_space_key_key` ON `ticket_connections` (`space_key`);--> statement-breakpoint
CREATE TABLE `ticket_links` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`issue_id` text NOT NULL,
	`issue_key` text NOT NULL,
	`kind` text DEFAULT 'build' NOT NULL,
	`session_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `ticket_connections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "ticket_links_kind_check" CHECK("ticket_links"."kind" IN ('research', 'work', 'build'))
);
--> statement-breakpoint
CREATE INDEX `ticket_links_session_id_idx` ON `ticket_links` (`session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ticket_links_connection_id_issue_id_key` ON `ticket_links` (`connection_id`,`issue_id`);