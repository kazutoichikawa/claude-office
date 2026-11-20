-- 初回マイグレーション（drizzle-kit generate で生成後、手で編集）。
-- 旧 server/schema.sql で作成済みの DB にもそのまま適用できるよう、既存のものは作らない書き方にしてある。
CREATE TABLE IF NOT EXISTS "departments" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"grid_col" integer NOT NULL,
	"grid_row" integer NOT NULL,
	"scenario_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "departments_grid_col_grid_row_key" UNIQUE("grid_col","grid_row"),
	CONSTRAINT "departments_grid_col_check" CHECK ("departments"."grid_col" >= 0),
	CONSTRAINT "departments_grid_row_check" CHECK ("departments"."grid_row" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "products" (
	"name" text PRIMARY KEY NOT NULL,
	"icon" text NOT NULL,
	"description" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scenarios" (
	"id" text PRIMARY KEY NOT NULL,
	"request" text NOT NULL,
	"steps" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"department_id" text NOT NULL,
	"status" text DEFAULT 'idle' NOT NULL,
	"url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_status_check" CHECK ("sessions"."status" IN ('idle', 'working', 'done'))
);
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_department_id_fkey') THEN
		ALTER TABLE "sessions" ADD CONSTRAINT "sessions_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_department_id_idx" ON "sessions" USING btree ("department_id");