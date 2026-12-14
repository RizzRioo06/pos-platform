/*
  Warnings:

  - A unique constraint covering the columns `[linkedMenuItemId]` on the table `ModifierOption` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "isDailyItem" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ModifierOption" ADD COLUMN     "linkedMenuItemId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "ModifierOption_linkedMenuItemId_key" ON "ModifierOption"("linkedMenuItemId");

-- AddForeignKey
ALTER TABLE "ModifierOption" ADD CONSTRAINT "ModifierOption_linkedMenuItemId_fkey" FOREIGN KEY ("linkedMenuItemId") REFERENCES "MenuItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
