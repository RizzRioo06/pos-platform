ALTER TABLE "Order" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK ("discountAmount" >= 0);
ALTER TABLE "OrderItem" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK ("discountAmount" >= 0);

CREATE TABLE "SalesPromotion" (
  "id" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "kind" VARCHAR(16) NOT NULL CHECK ("kind" IN ('PERCENT', 'FIXED', 'UNIT_PRICE')),
  "value" DECIMAL(10,2) NOT NULL CHECK ("value" > 0 AND ("kind" <> 'PERCENT' OR "value" < 100)),
  "startsOn" VARCHAR(10) NOT NULL,
  "endsOn" VARCHAR(10) NOT NULL,
  "disabledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesPromotion_pkey" PRIMARY KEY ("id"),
  CHECK ("startsOn" <= "endsOn")
);
