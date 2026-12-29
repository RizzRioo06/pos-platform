ALTER TABLE "ShopSettings"
  ADD COLUMN "storefrontPreset" VARCHAR(12) NOT NULL DEFAULT 'SHOP',
  ADD COLUMN "brandColor" VARCHAR(7),
  ADD COLUMN "accentColor" VARCHAR(7),
  ADD COLUMN "heroImageUrl" TEXT,
  ADD COLUMN "heroTitle" VARCHAR(80),
  ADD COLUMN "heroSubtitle" VARCHAR(80),
  ADD COLUMN "heroDescription" VARCHAR(300),
  ADD COLUMN "heroButtonLabel" VARCHAR(40),
  ADD CONSTRAINT "ShopSettings_presentation" CHECK (
    "storefrontPreset" IN ('SHOP', 'FOOD', 'RETAIL')
    AND "brandColor" ~ '^#[0-9A-Fa-f]{6}$'
    AND "accentColor" ~ '^#[0-9A-Fa-f]{6}$'
  );

-- Preserve food-service presentation for existing configured shops.
-- A fresh database also contains a bootstrap profile and must remain neutral.
UPDATE "ShopSettings" SET "storefrontPreset" = 'FOOD'
WHERE "name" <> 'Your shop' OR "logoUrl" IS NOT NULL OR EXISTS (SELECT 1 FROM "MenuItem");
