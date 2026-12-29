ALTER TYPE "PaymentMethod" ADD VALUE 'SPLIT';
ALTER TABLE "Order" ADD COLUMN "splitBillId" UUID;
CREATE INDEX "Order_splitBillId_idx" ON "Order"("splitBillId");

CREATE TABLE "SplitTender" (
  "id" UUID PRIMARY KEY,
  "requestId" UUID NOT NULL UNIQUE,
  "billId" UUID NOT NULL,
  "orderId" UUID NOT NULL REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "position" INTEGER NOT NULL CHECK ("position" > 0),
  "mode" VARCHAR(10) NOT NULL CHECK ("mode" IN ('CUSTOM','EQUAL','ITEMS','STRIPE')),
  "method" "PaymentMethod" NOT NULL CHECK ("method" IN ('CASH','PROMPTPAY','CARD')),
  "amount" DECIMAL(10,2) NOT NULL CHECK ("amount" > 0),
  "received" DECIMAL(10,2) NOT NULL CHECK ("received" >= "amount"),
  "itemIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  "people" INTEGER,
  "actorId" UUID,
  "stripePaymentId" UUID UNIQUE REFERENCES "StripePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voidedAt" TIMESTAMP(3),
  UNIQUE ("billId","position"),
  CHECK (("mode"='STRIPE') = ("stripePaymentId" IS NOT NULL)),
  CHECK ("method"='CASH' OR "received"="amount"),
  CHECK ("method"<>'CARD' OR "stripePaymentId" IS NOT NULL)
);
CREATE INDEX "SplitTender_orderId_idx" ON "SplitTender"("orderId");

CREATE TABLE "SplitRefund" (
  "id" UUID PRIMARY KEY,
  "tenderId" UUID NOT NULL REFERENCES "SplitTender"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "requestId" UUID NOT NULL UNIQUE,
  "actorId" UUID NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL CHECK ("amount" > 0),
  "reason" VARCHAR(120) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SplitRefund_tenderId_idx" ON "SplitRefund"("tenderId");
