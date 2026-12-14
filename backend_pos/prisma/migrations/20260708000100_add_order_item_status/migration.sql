-- Add item-level cancellation support without changing existing order rows.
CREATE TYPE "OrderItemStatus" AS ENUM ('ACTIVE', 'CANCELLED');

ALTER TABLE "OrderItem"
ADD COLUMN "status" "OrderItemStatus" NOT NULL DEFAULT 'ACTIVE';

CREATE INDEX "OrderItem_status_idx" ON "OrderItem"("status");
