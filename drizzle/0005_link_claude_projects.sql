-- 部署を Claude（chat/cowork）のプロジェクトと紐づける。Claude Code の作業フォルダ（path）とセッション ID は廃止。
ALTER TABLE "departments" DROP CONSTRAINT "departments_path_key";--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "claude_project_id" text;--> statement-breakpoint
ALTER TABLE "departments" DROP COLUMN "path";--> statement-breakpoint
ALTER TABLE "departments" DROP COLUMN "claude_session_id";--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_claude_project_id_key" UNIQUE("claude_project_id");