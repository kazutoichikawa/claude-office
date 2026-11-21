CREATE TABLE "product_costs" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"item" text NOT NULL,
	"amount" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_costs_item_check" CHECK (char_length("product_costs"."item") BETWEEN 1 AND 40),
	CONSTRAINT "product_costs_amount_check" CHECK ("product_costs"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_sales" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"item" text NOT NULL,
	"amount" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_sales_item_check" CHECK (char_length("product_sales"."item") BETWEEN 1 AND 40),
	CONSTRAINT "product_sales_amount_check" CHECK ("product_sales"."amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "icon" SET DEFAULT '📦';--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "description" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "target_revenue" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_sales" ADD CONSTRAINT "product_sales_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_costs_product_id_idx" ON "product_costs" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "product_sales_product_id_idx" ON "product_sales" USING btree ("product_id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_name_check" CHECK (char_length("products"."name") BETWEEN 1 AND 40);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_description_check" CHECK (char_length("products"."description") <= 5000);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_target_revenue_check" CHECK ("products"."target_revenue" >= 0);