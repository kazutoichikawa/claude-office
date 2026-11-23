ALTER TABLE "sessions" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "link_token" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_link_token_key" UNIQUE("link_token");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_kind_check" CHECK ("sessions"."kind" IS NULL OR "sessions"."kind" IN ('code', 'chat', 'cowork'));