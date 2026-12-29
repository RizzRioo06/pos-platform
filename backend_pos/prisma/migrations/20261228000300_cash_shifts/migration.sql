CREATE TYPE "CashMovementKind" AS ENUM ('CASH', 'PROMPTPAY', 'CASH_IN', 'CASH_OUT', 'CASH_REFUND');

CREATE TABLE "CashShift" (
    "id" UUID PRIMARY KEY,
    "openRequest" VARCHAR(64) NOT NULL UNIQUE,
    "activeSlot" INTEGER UNIQUE,
    "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
    "openedBy" UUID NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openingFloat" DECIMAL(10,2) NOT NULL CHECK ("openingFloat" >= 0),
    "closedBy" UUID,
    "closedAt" TIMESTAMP(3),
    "expectedCash" DECIMAL(16,2),
    "countedCash" DECIMAL(16,2) CHECK ("countedCash" >= 0),
    CONSTRAINT "CashShift_state" CHECK (
      ("activeSlot" IS NOT NULL AND "activeSlot" = 1 AND "closedAt" IS NULL
        AND "closedBy" IS NULL AND "countedCash" IS NULL AND "expectedCash" IS NULL)
      OR ("activeSlot" IS NULL AND "closedAt" IS NOT NULL AND "closedBy" IS NOT NULL
        AND "countedCash" IS NOT NULL AND "expectedCash" IS NOT NULL)
    )
);
CREATE INDEX "CashShift_closedAt_id_idx" ON "CashShift"("closedAt", "id");

CREATE TABLE "CashMovement" (
    "id" UUID PRIMARY KEY,
    "shiftId" UUID NOT NULL REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "position" INTEGER NOT NULL CHECK ("position" > 0),
    "actorId" UUID,
    "kind" "CashMovementKind" NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL CHECK ("amount" >= 0),
    "reason" VARCHAR(160),
    "paymentId" UUID UNIQUE,
    "requestId" VARCHAR(64) UNIQUE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("shiftId", "position"),
    CONSTRAINT "CashMovement_source" CHECK (
      ("kind" IN ('CASH', 'PROMPTPAY') AND "paymentId" IS NOT NULL AND "requestId" IS NULL AND "reason" IS NULL)
      OR ("kind" IN ('CASH_IN', 'CASH_OUT', 'CASH_REFUND') AND "amount" > 0 AND "paymentId" IS NULL
        AND "requestId" IS NOT NULL AND "reason" IS NOT NULL AND "actorId" IS NOT NULL)
    )
);
