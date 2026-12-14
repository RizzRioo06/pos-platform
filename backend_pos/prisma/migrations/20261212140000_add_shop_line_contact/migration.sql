-- Preserve the public LINE contact feature without a client-specific default.
ALTER TABLE "ShopSettings" ADD COLUMN "lineId" TEXT;
