-- Add persisted ordering for modifier options and backfill existing rows.
ALTER TABLE "ModifierOption"
ADD COLUMN "orderIndex" INTEGER NOT NULL DEFAULT 0;

WITH ordered_options AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "modifierGroupId"
      ORDER BY "createdAt" ASC, id ASC
    ) - 1 AS new_order_index
  FROM "ModifierOption"
)
UPDATE "ModifierOption" AS option
SET "orderIndex" = ordered_options.new_order_index
FROM ordered_options
WHERE option.id = ordered_options.id;