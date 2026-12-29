-- Preserve the previous catalog form for every existing shop.
ALTER TABLE "ShopSettings"
  ADD COLUMN "stockedProductDefault" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "previousOrdering" JSONB;
