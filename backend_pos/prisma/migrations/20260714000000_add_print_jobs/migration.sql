CREATE TYPE "PrintJobStatus" AS ENUM (
  'PENDING',
  'QUEUED',
  'DISPATCHED',
  'RECEIVED',
  'PRINTING',
  'PRINTED',
  'FAILED',
  'RETRYING',
  'CANCELLED'
);

CREATE TYPE "PrintJobType" AS ENUM (
  'KITCHEN',
  'RECEIPT',
  'DELIVERY_SLIP',
  'REPRINT'
);

CREATE TABLE "PrintJob" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "orderId" UUID NOT NULL,
  "printerId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL DEFAULT 'default',
  "printType" "PrintJobType" NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "PrintJobStatus" NOT NULL DEFAULT 'PENDING',
  "priority" INTEGER NOT NULL DEFAULT 0,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "queuedAt" TIMESTAMP(3),
  "dispatchedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "errorCode" TEXT,
  "androidDeviceId" TEXT,

  CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrintJob_idempotencyKey_key" ON "PrintJob"("idempotencyKey");
CREATE INDEX "PrintJob_status_priority_createdAt_idx" ON "PrintJob"("status", "priority", "createdAt");
CREATE INDEX "PrintJob_printerId_status_createdAt_idx" ON "PrintJob"("printerId", "status", "createdAt");
CREATE INDEX "PrintJob_branchId_printerId_status_idx" ON "PrintJob"("branchId", "printerId", "status");
CREATE INDEX "PrintJob_orderId_idx" ON "PrintJob"("orderId");

ALTER TABLE "PrintJob"
  ADD CONSTRAINT "PrintJob_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
