-- Existing shops inherit the original restaurant settings until an administrator saves.
ALTER TABLE "ShopSettings"
    ADD COLUMN "orderingVersion" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "defaultOrderType" "OrderType",
    ADD COLUMN "defaultDeliveryFee" DECIMAL(10,2),
    ADD COLUMN "defaultBoxFee" DECIMAL(10,2),
    ADD COLUMN "opensAt" VARCHAR(5),
    ADD COLUMN "closesAt" VARCHAR(5),
    ADD CONSTRAINT "ShopSettings_nonnegative_defaults" CHECK (
        "defaultDeliveryFee" >= 0 AND "defaultBoxFee" >= 0 AND "orderingVersion" >= 0
    ),
    ADD CONSTRAINT "ShopSettings_ordering_hours" CHECK (
        ("opensAt" IS NULL AND "closesAt" IS NULL) OR
        ("opensAt" IS NOT NULL AND "closesAt" IS NOT NULL AND
         "opensAt" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
         "closesAt" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
         ("opensAt" <> "closesAt" OR "opensAt" = '00:00'))
    );
