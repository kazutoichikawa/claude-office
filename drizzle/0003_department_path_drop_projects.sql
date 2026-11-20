-- 作業フォルダ（path）を departments で管理し、projects テーブルを廃止する（手書きのマイグレーション）。
-- 既存の部署は ~/projects/claude-company-workspaces/<部署ID> にする（~ はサーバーがホームに展開）。
ALTER TABLE "departments" ADD COLUMN "path" text;--> statement-breakpoint
UPDATE "departments" SET "path" = '~/projects/claude-company-workspaces/' || "id" WHERE "path" IS NULL;--> statement-breakpoint
ALTER TABLE "departments" ALTER COLUMN "path" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_path_key" UNIQUE("path");--> statement-breakpoint
ALTER TABLE "departments" DROP CONSTRAINT "departments_project_id_fkey";--> statement-breakpoint
ALTER TABLE "departments" DROP CONSTRAINT "departments_project_id_key";--> statement-breakpoint
ALTER TABLE "departments" DROP COLUMN "project_id";--> statement-breakpoint
DROP TABLE "projects";
