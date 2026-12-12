-- Add minimum lease fields for atomic print-job claiming.
ALTER TABLE "PrintJob"
  ADD COLUMN "claimedBy" TEXT,
  ADD COLUMN "claimedAt" TIMESTAMP(3),
  ADD COLUMN "leaseExpiresAt" TIMESTAMP(3);

-- Supports the claim query:
-- branchId + printerId + dispatchable status + expired/unclaimed lease + priority/createdAt ordering.
CREATE INDEX "PrintJob_claim_idx"
  ON "PrintJob"("branchId", "printerId", "status", "leaseExpiresAt", "priority", "createdAt");

CREATE TYPE "IdempotencyStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

CREATE TABLE "OrderIdempotencyKey" (
  "id" UUID NOT NULL,
  "key" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "status" "IdempotencyStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "orderId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderIdempotencyKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderIdempotencyKey_key_key" ON "OrderIdempotencyKey"("key");
CREATE UNIQUE INDEX "OrderIdempotencyKey_orderId_key" ON "OrderIdempotencyKey"("orderId");
CREATE INDEX "OrderIdempotencyKey_status_createdAt_idx" ON "OrderIdempotencyKey"("status", "createdAt");

ALTER TABLE "OrderIdempotencyKey"
  ADD CONSTRAINT "OrderIdempotencyKey_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
