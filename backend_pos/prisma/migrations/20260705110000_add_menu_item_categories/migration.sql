CREATE TABLE "MenuItemCategory" (
    "menuItemId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,

    CONSTRAINT "MenuItemCategory_pkey" PRIMARY KEY ("menuItemId", "categoryId")
);

CREATE INDEX "MenuItemCategory_categoryId_idx" ON "MenuItemCategory"("categoryId");

ALTER TABLE "MenuItemCategory"
ADD CONSTRAINT "MenuItemCategory_menuItemId_fkey"
FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MenuItemCategory"
ADD CONSTRAINT "MenuItemCategory_categoryId_fkey"
FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "MenuItemCategory" ("menuItemId", "categoryId")
SELECT "id", "categoryId"
FROM "MenuItem"
ON CONFLICT DO NOTHING;