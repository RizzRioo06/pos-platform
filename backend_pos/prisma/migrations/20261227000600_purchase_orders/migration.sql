-- AlterTable
ALTER TABLE "ProductReceipt" ADD COLUMN     "purchaseLineId" UUID;

-- AlterTable
ALTER TABLE "RetailReturn" ADD COLUMN     "replacementCost" DECIMAL(10,2);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(64) NOT NULL,
    "supplierId" UUID NOT NULL,
    "supplierName" VARCHAR(120) NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "sku" VARCHAR(64),
    "itemName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "received" INTEGER NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailSaleCost" (
    "orderItemId" UUID NOT NULL,
    "unitCost" DECIMAL(10,2),

    CONSTRAINT "RetailSaleCost_pkey" PRIMARY KEY ("orderItemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_reference_key" ON "PurchaseOrder"("reference");

-- CreateIndex
CREATE INDEX "PurchaseOrder_createdAt_idx" ON "PurchaseOrder"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseLine_purchaseOrderId_menuItemId_key" ON "PurchaseLine"("purchaseOrderId", "menuItemId");

-- CreateIndex
CREATE INDEX "ProductReceipt_purchaseLineId_idx" ON "ProductReceipt"("purchaseLineId");

-- CreateIndex
CREATE INDEX "ProductReceipt_menuItemId_createdAt_idx" ON "ProductReceipt"("menuItemId", "createdAt");

-- AddForeignKey
ALTER TABLE "ProductReceipt" ADD CONSTRAINT "ProductReceipt_purchaseLineId_fkey" FOREIGN KEY ("purchaseLineId") REFERENCES "PurchaseLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailSaleCost" ADD CONSTRAINT "RetailSaleCost_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_valid_amounts"
  CHECK ("quantity" > 0 AND "received" BETWEEN 0 AND "quantity" AND "unitCost" >= 0);
