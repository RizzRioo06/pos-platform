DELETE FROM "DailySpecial" duplicate
USING "DailySpecial" keeper
WHERE duplicate."menuItemId" = keeper."menuItemId"
  AND (
    duplicate."createdAt" > keeper."createdAt"
    OR (
      duplicate."createdAt" = keeper."createdAt"
      AND duplicate."id" > keeper."id"
    )
  );

CREATE UNIQUE INDEX "DailySpecial_menuItemId_key" ON "DailySpecial"("menuItemId");
