-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "allowAddOns" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allowModifiers" BOOLEAN NOT NULL DEFAULT false;
