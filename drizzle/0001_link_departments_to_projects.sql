-- 部署を Claude Code のプロジェクトと 1対1 で紐づける（drizzle-kit generate で生成後、既存行の移行を手で追加）。
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_path_key" UNIQUE("path")
);
--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "project_id" text;--> statement-breakpoint
-- 既存の部署に1つずつプロジェクトを作って紐づける（パスは仮。実際のフォルダに差し替える）
INSERT INTO "projects" ("id", "name", "path")
SELECT 'proj-' || "id", "name", '/demo/' || "id" FROM "departments"
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "departments" SET "project_id" = 'proj-' || "id" WHERE "project_id" IS NULL;--> statement-breakpoint
ALTER TABLE "departments" ALTER COLUMN "project_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_project_id_key" UNIQUE("project_id");