ALTER TABLE "ticket_links" DROP CONSTRAINT "ticket_links_issue_id_key";--> statement-breakpoint
ALTER TABLE "ticket_connections" DROP CONSTRAINT "ticket_connections_single_check";--> statement-breakpoint
ALTER TABLE "ticket_connections" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ticket_connections" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_links" ADD COLUMN "connection_id" text;--> statement-breakpoint
-- いままでの接続設定は1行だけ（id は 'default'）なので、紐付けはすべてそのスペースのもの
UPDATE "ticket_links" SET "connection_id" = 'default';--> statement-breakpoint
ALTER TABLE "ticket_links" ALTER COLUMN "connection_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_links" ADD CONSTRAINT "ticket_links_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "public"."ticket_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_connections" ADD CONSTRAINT "ticket_connections_space_key_key" UNIQUE("space_key");--> statement-breakpoint
ALTER TABLE "ticket_links" ADD CONSTRAINT "ticket_links_connection_id_issue_id_key" UNIQUE("connection_id","issue_id");