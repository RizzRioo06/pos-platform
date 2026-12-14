-- CreateEnum
CREATE TYPE "DishAdjustmentReason" AS ENUM ('STAFF_CONSUMPTION');

-- CreateTable
CREATE TABLE "DishAdjustment" (
    "id" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" "DishAdjustmentReason" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DishAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DishAdjustment_menuItemId_idx" ON "DishAdjustment"("menuItemId");

-- CreateIndex
CREATE INDEX "DishAdjustment_reason_idx" ON "DishAdjustment"("reason");

-- CreateIndex
CREATE INDEX "DishAdjustment_createdAt_idx" ON "DishAdjustment"("createdAt");

-- AddForeignKey
ALTER TABLE "DishAdjustment" ADD CONSTRAINT "DishAdjustment_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;