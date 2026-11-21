CREATE TABLE "flow_edges" (
	"from_session_id" text NOT NULL,
	"to_session_id" text NOT NULL,
	CONSTRAINT "flow_edges_pkey" PRIMARY KEY("from_session_id","to_session_id"),
	CONSTRAINT "flow_edges_no_self_loop" CHECK ("flow_edges"."from_session_id" <> "flow_edges"."to_session_id")
);
--> statement-breakpoint
CREATE TABLE "flow_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"department_id" text NOT NULL,
	"session_id" text NOT NULL,
	"skill" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"parent_run_id" text,
	"output_dir" text,
	"result_text" text,
	"error" text,
	"permission_denials" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "flow_runs_trigger_check" CHECK ("flow_runs"."trigger" IN ('manual', 'detected', 'flow')),
	CONSTRAINT "flow_runs_status_check" CHECK ("flow_runs"."status" IN ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "flow_steps" (
	"session_id" text PRIMARY KEY NOT NULL,
	"skill" text NOT NULL,
	"args" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "claude_code_cwd" text;--> statement-breakpoint
ALTER TABLE "flow_edges" ADD CONSTRAINT "flow_edges_from_session_id_fkey" FOREIGN KEY ("from_session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_edges" ADD CONSTRAINT "flow_edges_to_session_id_fkey" FOREIGN KEY ("to_session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_runs" ADD CONSTRAINT "flow_runs_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_runs" ADD CONSTRAINT "flow_runs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_steps" ADD CONSTRAINT "flow_steps_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "flow_edges_to_session_id_idx" ON "flow_edges" USING btree ("to_session_id");--> statement-breakpoint
CREATE INDEX "flow_runs_department_id_started_at_idx" ON "flow_runs" USING btree ("department_id","started_at");