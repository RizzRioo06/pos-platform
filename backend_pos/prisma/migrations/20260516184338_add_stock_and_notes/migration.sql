-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "hasStockTracking" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "initialStock" INTEGER,
ADD COLUMN     "stock" INTEGER;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "customerNote" VARCHAR(500);
