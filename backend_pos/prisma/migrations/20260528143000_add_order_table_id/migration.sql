ALTER TABLE "Order" ADD COLUMN "tableId" UUID;

CREATE INDEX "Order_tableId_idx" ON "Order"("tableId");

ALTER TABLE "Order"
ADD CONSTRAINT "Order_tableId_fkey"
FOREIGN KEY ("tableId") REFERENCES "Table"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
