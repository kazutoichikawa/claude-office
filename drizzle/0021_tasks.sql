CREATE TABLE "tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'backlog' NOT NULL,
	"start_date" date,
	"end_date" date,
	"department_id" text,
	"session_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_title_check" CHECK (char_length("tasks"."title") BETWEEN 1 AND 80),
	CONSTRAINT "tasks_note_check" CHECK (char_length("tasks"."note") <= 5000),
	CONSTRAINT "tasks_status_check" CHECK ("tasks"."status" IN ('backlog', 'todo', 'doing', 'review', 'done')),
	CONSTRAINT "tasks_dates_check" CHECK (("tasks"."start_date" IS NULL) = ("tasks"."end_date" IS NULL) AND ("tasks"."start_date" IS NULL OR "tasks"."start_date" <= "tasks"."end_date"))
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_department_id_idx" ON "tasks" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "tasks_session_id_idx" ON "tasks" USING btree ("session_id");