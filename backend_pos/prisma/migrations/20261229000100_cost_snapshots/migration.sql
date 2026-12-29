CREATE TABLE "CostSnapshot" (
    "id" SERIAL PRIMARY KEY,
    "orderItemId" UUID UNIQUE REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "adjustmentId" UUID UNIQUE REFERENCES "DishAdjustment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "movementId" INTEGER UNIQUE REFERENCES "ProductMovement"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "totalCost" DECIMAL(38,8),
    "basis" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CostSnapshot_single_source" CHECK (num_nonnulls("orderItemId", "adjustmentId", "movementId") = 1),
    CONSTRAINT "CostSnapshot_basis" CHECK ("basis" IN ('RECIPE', 'RECEIPT')),
    CONSTRAINT "CostSnapshot_cost" CHECK ("totalCost" >= 0)
);
