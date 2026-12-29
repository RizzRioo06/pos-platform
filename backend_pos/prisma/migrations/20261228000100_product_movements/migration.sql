CREATE TYPE "MovementKind" AS ENUM (
  'OPENING', 'STOCK_ADJUSTED', 'RESTOCKED', 'STOCK_RECEIVED', 'SALE',
  'CANCELLATION', 'RETURN', 'EXCHANGE', 'STAFF_USE', 'STAFF_REVERSAL',
  'COUNT', 'DAMAGE', 'LOSS'
);

CREATE TABLE "ProductMovement" (
    "id" SERIAL PRIMARY KEY,
    "menuItemId" UUID NOT NULL REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "itemName" TEXT NOT NULL,
    "sku" VARCHAR(64),
    "kind" "MovementKind" NOT NULL,
    "before" INTEGER CHECK ("before" >= 0),
    "after" INTEGER CHECK ("after" >= 0),
    "reference" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("before" IS NOT NULL OR "after" IS NOT NULL)
);
CREATE INDEX "ProductMovement_menuItemId_id_idx" ON "ProductMovement"("menuItemId", "id");
CREATE INDEX "ProductMovement_kind_id_idx" ON "ProductMovement"("kind", "id");
CREATE INDEX "ProductMovement_reference_idx" ON "ProductMovement"("reference");
CREATE UNIQUE INDEX "ProductMovement_adjustment_reference_item"
  ON "ProductMovement"("reference", "menuItemId") WHERE "kind" IN ('COUNT', 'DAMAGE', 'LOSS');
