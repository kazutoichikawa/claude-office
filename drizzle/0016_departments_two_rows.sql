-- 部署の区画を「縦2段・増えると右へ」に並べ直す。
-- 今の並び（上の段から、左の列から）の順番のまま、左の列から上の段・下の段の順に詰める。
-- (grid_col, grid_row) の UNIQUE とぶつからないよう、先に全部を下へずらしてから置き直す。
UPDATE "departments" SET "grid_row" = "grid_row" + 1000000;--> statement-breakpoint
UPDATE "departments" AS d
SET "grid_col" = o.i / 2, "grid_row" = o.i % 2
FROM (
  SELECT "id", (row_number() OVER (ORDER BY "grid_row", "grid_col", "id") - 1)::integer AS i
  FROM "departments"
) AS o
WHERE d."id" = o."id";
