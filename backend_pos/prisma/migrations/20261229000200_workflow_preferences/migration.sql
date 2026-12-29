BEGIN;
ALTER TABLE "ShopSettings"
  ADD COLUMN "tableOrdering" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "automaticKitchen" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "printReceiptByDefault" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "acceptCash" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "acceptPromptPay" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Order" ADD COLUMN "automaticKitchen" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Table" ADD COLUMN "deliveryLink" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Category" ADD COLUMN "scheduledOnly" BOOLEAN NOT NULL DEFAULT false;

-- Translate the previous conventions once. Future renames are display-only.
UPDATE "Table" SET "deliveryLink" = true WHERE lower(btrim(name)) = 'delivery';
UPDATE "Category" c SET "scheduledOnly" = true
WHERE lower(btrim(c."nameEn")) IN ('daily special','daily specials','special menu','specials')
  AND (NOT EXISTS (SELECT FROM "MenuItem" m WHERE m."categoryId"=c.id)
    OR EXISTS (SELECT FROM "MenuItem" m WHERE m."categoryId"=c.id
      AND (m."sendToKitchen" OR m."isDailyItem" OR EXISTS
        (SELECT FROM "DailySpecial" d WHERE d."menuItemId"=m.id))));
COMMIT;
