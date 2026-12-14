CREATE INDEX IF NOT EXISTS "Category_isActive_orderIndex_createdAt_idx"
  ON "Category"("isActive", "orderIndex", "createdAt");

CREATE INDEX IF NOT EXISTS "MenuItem_isActive_categoryId_createdAt_idx"
  ON "MenuItem"("isActive", "categoryId", "createdAt");

CREATE INDEX IF NOT EXISTS "DailySpecial_dayOfWeek_createdAt_idx"
  ON "DailySpecial"("dayOfWeek", "createdAt");
