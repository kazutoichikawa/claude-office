CREATE TABLE "ticket_connections" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"site_url" text NOT NULL,
	"cloud_id" text NOT NULL,
	"space_id" text NOT NULL,
	"space_key" text NOT NULL,
	"account_email" text NOT NULL,
	"account_id" text NOT NULL,
	"issue_type_id" text NOT NULL,
	"start_date_field_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_connections_single_check" CHECK ("ticket_connections"."id" = 'default')
);
--> statement-breakpoint
CREATE TABLE "ticket_links" (
	"id" text PRIMARY KEY NOT NULL,
	"issue_id" text NOT NULL,
	"issue_key" text NOT NULL,
	"kind" text DEFAULT 'build' NOT NULL,
	"session_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_links_issue_id_key" UNIQUE("issue_id"),
	CONSTRAINT "ticket_links_kind_check" CHECK ("ticket_links"."kind" IN ('research', 'work', 'build'))
);
--> statement-breakpoint
ALTER TABLE "ticket_links" ADD CONSTRAINT "ticket_links_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_links_session_id_idx" ON "ticket_links" USING btree ("session_id");