CREATE TABLE "Supplier" (
  "id" UUID PRIMARY KEY,
  "name" VARCHAR(120) NOT NULL,
  "nameKey" TEXT NOT NULL,
  "phone" VARCHAR(40),
  "email" VARCHAR(254),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "Supplier_nameKey_key" ON "Supplier"("nameKey");

CREATE TABLE "ProductReceipt" (
  "id" UUID PRIMARY KEY,
  "menuItemId" UUID NOT NULL REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "itemName" TEXT NOT NULL,
  "sku" VARCHAR(64),
  "reference" VARCHAR(64) NOT NULL,
  "supplierId" UUID REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierName" VARCHAR(120),
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "unitCost" DECIMAL(10,2) CHECK ("unitCost" >= 0),
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "ProductReceipt_menuItemId_reference_key" ON "ProductReceipt"("menuItemId","reference");
CREATE INDEX "ProductReceipt_supplierId_createdAt_idx" ON "ProductReceipt"("supplierId","createdAt");
CREATE INDEX "ProductReceipt_createdAt_idx" ON "ProductReceipt"("createdAt");
