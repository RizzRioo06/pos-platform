-- CreateEnum
CREATE TYPE "StripePaymentState" AS ENUM ('CREATING', 'OPEN', 'PENDING', 'FAILED', 'CANCELLED', 'EXPIRED', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'CARD';

-- CreateTable
CREATE TABLE "StripePayment" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "activeOrderId" UUID,
    "sessionId" TEXT,
    "intentId" TEXT,
    "chargeId" TEXT,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'thb',
    "promptPay" BOOLEAN NOT NULL,
    "method" "PaymentMethod",
    "status" "StripePaymentState" NOT NULL DEFAULT 'CREATING',
    "failureCode" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StripePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StripeRefund" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "refundId" TEXT,
    "actorId" UUID,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "succeededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StripeRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StripeWebhookEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StripePayment_activeOrderId_key" ON "StripePayment"("activeOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "StripePayment_sessionId_key" ON "StripePayment"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "StripePayment_intentId_key" ON "StripePayment"("intentId");

-- CreateIndex
CREATE UNIQUE INDEX "StripePayment_chargeId_key" ON "StripePayment"("chargeId");

-- CreateIndex
CREATE INDEX "StripePayment_orderId_createdAt_idx" ON "StripePayment"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StripeRefund_refundId_key" ON "StripeRefund"("refundId");

-- CreateIndex
CREATE INDEX "StripeRefund_paymentId_idx" ON "StripeRefund"("paymentId");

-- CreateIndex
CREATE INDEX "StripeRefund_succeededAt_idx" ON "StripeRefund"("succeededAt");

-- AddForeignKey
ALTER TABLE "StripePayment" ADD CONSTRAINT "StripePayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StripeRefund" ADD CONSTRAINT "StripeRefund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "StripePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StripePayment" ADD CONSTRAINT "StripePayment_amount_check"
    CHECK ("amount" > 0 AND "currency" = 'thb' AND ("activeOrderId" IS NULL OR "activeOrderId" = "orderId"));
ALTER TABLE "StripeRefund" ADD CONSTRAINT "StripeRefund_amount_check" CHECK ("amount" > 0);
