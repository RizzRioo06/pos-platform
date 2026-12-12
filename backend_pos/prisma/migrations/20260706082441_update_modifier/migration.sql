/*
  Warnings:

  - You are about to drop the column `isRequired` on the `ModifierGroup` table. All the data in the column will be lost.
  - You are about to drop the column `isDefault` on the `ModifierOption` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "MenuItemModifierGroup" ADD COLUMN     "defaultModifierOptionId" UUID,
ADD COLUMN     "maxSelection" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "minSelection" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ModifierGroup" DROP COLUMN "isRequired";

-- AlterTable
ALTER TABLE "ModifierOption" DROP COLUMN "isDefault";

-- CreateIndex
CREATE INDEX "MenuItemModifierGroup_defaultModifierOptionId_idx" ON "MenuItemModifierGroup"("defaultModifierOptionId");

-- AddForeignKey
ALTER TABLE "MenuItemModifierGroup" ADD CONSTRAINT "MenuItemModifierGroup_defaultModifierOptionId_fkey" FOREIGN KEY ("defaultModifierOptionId") REFERENCES "ModifierOption"("id") ON DELETE SET NULL ON UPDATE CASCADE;
