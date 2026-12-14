/*
  Warnings:

  - You are about to drop the `MenuItemCategory` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "MenuItemCategory" DROP CONSTRAINT "MenuItemCategory_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "MenuItemCategory" DROP CONSTRAINT "MenuItemCategory_menuItemId_fkey";

-- DropTable
DROP TABLE "MenuItemCategory";
