ALTER TABLE "MenuItem"
  ADD COLUMN "sku" VARCHAR(64),
  ADD COLUMN "barcode" VARCHAR(80),
  ADD COLUMN "productCode" VARCHAR(64),
  ADD COLUMN "variantSize" VARCHAR(40),
  ADD COLUMN "variantColor" VARCHAR(40),
  ADD COLUMN "sendToKitchen" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX "MenuItem_sku_key" ON "MenuItem"("sku");
CREATE UNIQUE INDEX "MenuItem_barcode_key" ON "MenuItem"("barcode");
CREATE UNIQUE INDEX "MenuItem_active_variant_key" ON "MenuItem"
  ("productCode", lower(coalesce("variantSize", '')), lower(coalesce("variantColor", '')))
  WHERE "productCode" IS NOT NULL AND "isActive";
ALTER TABLE "OrderItem"
  ADD COLUMN "soldSku" VARCHAR(64),
  ADD COLUMN "trackedAtSale" BOOLEAN,
  ADD COLUMN "sendToKitchen" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "RetailReturn" (
  "id" UUID PRIMARY KEY,
  "orderItemId" UUID NOT NULL REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "restocked" BOOLEAN NOT NULL,
  "replacementSku" VARCHAR(64),
  "refund" DECIMAL(10,2) NOT NULL CHECK ("refund" >= 0),
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "RetailReturn_orderItemId_idx" ON "RetailReturn"("orderItemId");
CREATE INDEX "RetailReturn_createdAt_idx" ON "RetailReturn"("createdAt");
