-- The inherited migration inserts its client's name. Neutralize only that untouched
-- bootstrap row in new product databases; preserve every configured shop profile.
UPDATE "ShopSettings" SET "name" = 'Your shop'
WHERE "id" = 'shop' AND "name" = 'Ahnyar House'
  AND "createdAt" = "updatedAt" AND "showPublicPrices" = true
  AND "logoUrl" IS NULL AND "address" IS NULL AND "phone" IS NULL
  AND "email" IS NULL AND "websiteUrl" IS NULL AND "taxId" IS NULL
  AND "wifiSsid" IS NULL AND "wifiPassword" IS NULL AND "publishGuestWifi" = false
  AND "mapLink" IS NULL AND "facebookLink" IS NULL AND "lineId" IS NULL
  AND "receiptHeader" IS NULL AND "receiptFooter" IS NULL;
