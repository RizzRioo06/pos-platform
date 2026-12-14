-- CreateTable
CREATE TABLE "inventory_batches" (
    "id" SERIAL NOT NULL,
    "ingredient_id" INTEGER NOT NULL,
    "original_quantity" DOUBLE PRECISION NOT NULL,
    "remaining_quantity" DOUBLE PRECISION NOT NULL,
    "unit_cost" DOUBLE PRECISION NOT NULL,
    "total_cost" DOUBLE PRECISION NOT NULL,
    "purchased_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_batch_usages" (
    "id" SERIAL NOT NULL,
    "inventory_batch_id" INTEGER NOT NULL,
    "inventory_transaction_id" INTEGER NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit_cost" DOUBLE PRECISION NOT NULL,
    "total_cost" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_batch_usages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_batches_ingredient_id_idx" ON "inventory_batches"("ingredient_id");

-- CreateIndex
CREATE INDEX "inventory_batches_purchased_at_idx" ON "inventory_batches"("purchased_at");

-- CreateIndex
CREATE INDEX "inventory_batch_usages_inventory_batch_id_idx" ON "inventory_batch_usages"("inventory_batch_id");

-- CreateIndex
CREATE INDEX "inventory_batch_usages_inventory_transaction_id_idx" ON "inventory_batch_usages"("inventory_transaction_id");

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batch_usages" ADD CONSTRAINT "inventory_batch_usages_inventory_batch_id_fkey" FOREIGN KEY ("inventory_batch_id") REFERENCES "inventory_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batch_usages" ADD CONSTRAINT "inventory_batch_usages_inventory_transaction_id_fkey" FOREIGN KEY ("inventory_transaction_id") REFERENCES "inventory_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
