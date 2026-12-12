-- Add wifi settings fields expected by the current backend code.
ALTER TABLE "ShopSettings"
ADD COLUMN "wifiSsid" TEXT,
ADD COLUMN "wifiPassword" TEXT;