ALTER TABLE "tasks" DROP CONSTRAINT "tasks_status_check";--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "status" SET DEFAULT 'todo';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "steps_ready" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- 手順まで進んでいたタスク（バックログ以外）は、手順ができているものとして扱う
UPDATE "tasks" SET "steps_ready" = true WHERE "status" <> 'backlog';--> statement-breakpoint
-- バックログをなくす。手順を頼んであったものは steps_asked_at が残り、できるのを待つ
UPDATE "tasks" SET "status" = 'todo' WHERE "status" = 'backlog';--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_status_check" CHECK ("tasks"."status" IN ('todo', 'doing', 'review', 'done'));