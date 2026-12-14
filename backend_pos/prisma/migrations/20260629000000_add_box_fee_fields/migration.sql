-- Add box fee support for menu items and order item snapshots
ALTER TABLE "MenuItem"
ADD COLUMN "boxFeeEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "boxFee" DECIMAL(10,2) NOT NULL DEFAULT 5;

ALTER TABLE "OrderItem"
ADD COLUMN "boxFeeTotal" DECIMAL(10,2) NOT NULL DEFAULT 0;
