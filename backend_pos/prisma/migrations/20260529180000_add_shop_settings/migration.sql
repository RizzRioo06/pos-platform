CREATE TABLE "ShopSettings" (
    "id" TEXT NOT NULL DEFAULT 'shop',
    "name" TEXT NOT NULL DEFAULT 'Ahnyar House',
    "address" TEXT,
    "phone" TEXT,
    "taxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "ShopSettings" ("id", "name", "updatedAt")
VALUES ('shop', 'Ahnyar House', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
