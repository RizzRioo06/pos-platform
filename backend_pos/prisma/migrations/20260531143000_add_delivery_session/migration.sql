ALTER TABLE "Order"
ADD COLUMN "deliverySessionId" TEXT,
ADD COLUMN "deliverySessionCode" TEXT;

CREATE INDEX "Order_deliverySessionId_idx" ON "Order"("deliverySessionId");
