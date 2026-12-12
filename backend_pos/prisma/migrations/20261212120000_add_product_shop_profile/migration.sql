-- Existing shop information is preserved; new shops receive a neutral default.
ALTER TABLE "ShopSettings"
  ALTER COLUMN "name" SET DEFAULT 'Your shop',
  ADD COLUMN "logoUrl" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "websiteUrl" TEXT,
  ADD COLUMN "receiptHeader" TEXT,
  ADD COLUMN "receiptFooter" TEXT,
  ADD COLUMN "publishGuestWifi" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ShopSettings" ADD CONSTRAINT "ShopSettings_guest_wifi_ssid_check"
  CHECK (NOT "publishGuestWifi" OR NULLIF(BTRIM("wifiSsid"), '') IS NOT NULL);
