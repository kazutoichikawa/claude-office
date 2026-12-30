ALTER TABLE "tasks" ADD COLUMN "ref_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "meeting" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "minutes" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "steps" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_steps_check" CHECK (char_length("tasks"."steps") <= 5000);--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_meeting_check" CHECK (char_length("tasks"."meeting") <= 100);--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_ref_url_check" CHECK (char_length("tasks"."ref_url") <= 2000);--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_minutes_check" CHECK ("tasks"."minutes" BETWEEN 1 AND 100000);