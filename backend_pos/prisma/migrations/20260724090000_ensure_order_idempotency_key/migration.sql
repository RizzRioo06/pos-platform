DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'IdempotencyStatus') THEN
    CREATE TYPE "IdempotencyStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "OrderIdempotencyKey" (
  "id" UUID NOT NULL,
  "key" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "status" "IdempotencyStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "orderId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderIdempotencyKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrderIdempotencyKey_key_key" ON "OrderIdempotencyKey"("key");
CREATE UNIQUE INDEX IF NOT EXISTS "OrderIdempotencyKey_orderId_key" ON "OrderIdempotencyKey"("orderId");
CREATE INDEX IF NOT EXISTS "OrderIdempotencyKey_status_createdAt_idx" ON "OrderIdempotencyKey"("status", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'OrderIdempotencyKey_orderId_fkey'
  ) THEN
    ALTER TABLE "OrderIdempotencyKey"
      ADD CONSTRAINT "OrderIdempotencyKey_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;
