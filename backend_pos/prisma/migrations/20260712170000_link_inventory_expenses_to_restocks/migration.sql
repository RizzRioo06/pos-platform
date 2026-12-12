ALTER TABLE "expenses"
ADD COLUMN "inventory_transaction_id" INTEGER,
ADD COLUMN "inventory_batch_id" INTEGER;

CREATE UNIQUE INDEX "expenses_inventory_transaction_id_key"
ON "expenses"("inventory_transaction_id");

CREATE UNIQUE INDEX "expenses_inventory_batch_id_key"
ON "expenses"("inventory_batch_id");

ALTER TABLE "expenses"
ADD CONSTRAINT "expenses_inventory_transaction_id_fkey"
FOREIGN KEY ("inventory_transaction_id") REFERENCES "inventory_transactions"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "expenses"
ADD CONSTRAINT "expenses_inventory_batch_id_fkey"
FOREIGN KEY ("inventory_batch_id") REFERENCES "inventory_batches"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
