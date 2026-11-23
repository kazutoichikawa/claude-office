ALTER TABLE "flow_runs" DROP CONSTRAINT "flow_runs_trigger_check";--> statement-breakpoint
ALTER TABLE "flow_runs" DROP CONSTRAINT "flow_runs_status_check";--> statement-breakpoint
ALTER TABLE "flow_runs" ADD COLUMN "prompt" text;--> statement-breakpoint
ALTER TABLE "flow_runs" ADD COLUMN "approval_token" text;--> statement-breakpoint
ALTER TABLE "flow_steps" ADD COLUMN "webhook_token" text NOT NULL;--> statement-breakpoint
ALTER TABLE "flow_runs" ADD CONSTRAINT "flow_runs_approval_token_key" UNIQUE("approval_token");--> statement-breakpoint
ALTER TABLE "flow_steps" ADD CONSTRAINT "flow_steps_webhook_token_key" UNIQUE("webhook_token");--> statement-breakpoint
ALTER TABLE "flow_runs" ADD CONSTRAINT "flow_runs_trigger_check" CHECK ("flow_runs"."trigger" IN ('manual', 'detected', 'flow', 'webhook'));--> statement-breakpoint
ALTER TABLE "flow_runs" ADD CONSTRAINT "flow_runs_status_check" CHECK ("flow_runs"."status" IN ('waiting', 'running', 'succeeded', 'failed'));