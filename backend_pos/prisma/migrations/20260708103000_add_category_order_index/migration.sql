ALTER TABLE "Category"
ADD COLUMN "orderIndex" INTEGER NOT NULL DEFAULT 0;

WITH ranked_categories AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt" ASC, id ASC) - 1 AS order_index
  FROM "Category"
)
UPDATE "Category" AS c
SET "orderIndex" = ranked_categories.order_index
FROM ranked_categories
WHERE c.id = ranked_categories.id;
