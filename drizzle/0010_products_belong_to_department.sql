-- プロダクトを部署の子（1対多）にする。既存のプロダクト（部署に属さないデモの8件）は削除し、テーブルを作り直す（手書きのマイグレーション）。
DROP TABLE "products";--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"department_id" text NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"description" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "products_department_id_name_key" UNIQUE("department_id","name")
);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_department_id_idx" ON "products" USING btree ("department_id");
