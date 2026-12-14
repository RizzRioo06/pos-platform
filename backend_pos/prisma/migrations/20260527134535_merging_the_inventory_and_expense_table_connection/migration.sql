/*
  Warnings:

  - Changed the type of `type` on the `inventory_transactions` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
CREATE TYPE "InventoryTransactionType" AS ENUM ('RESTOCK', 'USED', 'WASTE');

-- CreateEnum
CREATE TYPE "ExpenseType" AS ENUM ('INVENTORY', 'OTHER');

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "ingredient_id" INTEGER,
ADD COLUMN     "type" "ExpenseType" NOT NULL DEFAULT 'OTHER';

-- AlterTable
ALTER TABLE "inventory_transactions" DROP COLUMN "type",
ADD COLUMN     "type" "InventoryTransactionType" NOT NULL;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
