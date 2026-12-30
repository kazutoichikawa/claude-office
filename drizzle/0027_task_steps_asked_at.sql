ALTER TABLE "tasks" ADD COLUMN "steps_asked_at" timestamp with time zone;--> statement-breakpoint
-- すでに手順を頼んであるタスクも、できた手順を受け取れるようにする
UPDATE "tasks" SET "steps_asked_at" = "created_at" WHERE "status" = 'backlog' AND "session_id" IS NOT NULL;
