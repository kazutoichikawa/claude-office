-- セッションの状態を Claude Code のフックに合わせた4つ（待機中・処理中・承認待ち・回答待ち）にする。
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_status_check";--> statement-breakpoint
-- 旧い値（working / done）は、まだフックのイベントを受けていないので待機中にする
UPDATE "sessions" SET "status" = 'idle' WHERE "status" NOT IN ('idle', 'processing', 'awaiting_approval', 'awaiting_input');--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_status_check" CHECK ("sessions"."status" IN ('idle', 'processing', 'awaiting_approval', 'awaiting_input'));