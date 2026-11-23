ALTER TABLE "sessions" ADD COLUMN "claude_code_session_id" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_claude_code_session_id_key" UNIQUE("claude_code_session_id");