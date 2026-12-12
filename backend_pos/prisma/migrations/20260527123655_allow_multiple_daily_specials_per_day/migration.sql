/*
  Warnings:

  - A unique constraint covering the columns `[dayOfWeek,menuItemId]` on the table `DailySpecial` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "DailySpecial_dayOfWeek_key";

-- CreateIndex
CREATE UNIQUE INDEX "DailySpecial_dayOfWeek_menuItemId_key" ON "DailySpecial"("dayOfWeek", "menuItemId");
