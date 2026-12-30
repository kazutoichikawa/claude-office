ALTER TABLE "tasks" DROP CONSTRAINT "tasks_department_id_fkey";
--> statement-breakpoint
DROP INDEX "tasks_department_id_idx";--> statement-breakpoint
ALTER TABLE "tasks" DROP COLUMN "department_id";