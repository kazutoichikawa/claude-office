-- Claude（セッション）に体の色を持たせ、名前に 1〜20 文字の制約を付ける（手書きのマイグレーション）。
ALTER TABLE "sessions" ADD COLUMN "color" text;--> statement-breakpoint
-- 既存の Claude には候補色からランダムに割り当てる（src/domain/rules.ts の CLAUDE_COLORS と同じ並び）
UPDATE "sessions" SET "color" = (ARRAY['#8f80ff','#4aa3df','#4fbf8f','#f2b84b','#e0705a','#e86fa6','#5fc6c1','#c9a15b','#b06fd8','#7fb24a'])[floor(random() * 10)::int + 1]
WHERE "color" IS NULL;--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "color" SET NOT NULL;--> statement-breakpoint
-- これまで画面で「Claude 2」のように自動で番号を付けていた分を、名前として保存する（同じ部署の同じ名前の2人目以降）
WITH numbered AS (
	SELECT "id", "title", row_number() OVER (PARTITION BY "department_id", "title" ORDER BY "created_at", "id") AS rn
	FROM "sessions"
)
UPDATE "sessions" s SET "title" = left(n."title", 20 - length(' ' || n.rn)) || ' ' || n.rn
FROM numbered n WHERE s."id" = n."id" AND n.rn > 1;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_title_check" CHECK (char_length("sessions"."title") BETWEEN 1 AND 20);
