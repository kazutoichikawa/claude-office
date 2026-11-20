-- 部署に紐づける Claude プロジェクトを UUID ではなく URL（https://claude.ai/…）で持つ。Cowork のプロジェクトにも対応するため。
ALTER TABLE "departments" RENAME COLUMN "claude_project_id" TO "claude_project_url";--> statement-breakpoint
-- これまで UUID だけを保存していた行は URL に直す
UPDATE "departments" SET "claude_project_url" = 'https://claude.ai/project/' || "claude_project_url"
WHERE "claude_project_url" IS NOT NULL AND "claude_project_url" NOT LIKE 'https://%';--> statement-breakpoint
ALTER TABLE "departments" DROP CONSTRAINT "departments_claude_project_id_key";--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_claude_project_url_key" UNIQUE("claude_project_url");