-- CreateEnum
CREATE TYPE "LoyaltyAction" AS ENUM ('EARN', 'REFUND', 'RESTORE', 'LINK', 'UNLINK', 'REDEEM', 'UNDO');

-- CreateTable
CREATE TABLE "LoyaltyProgram" (
    "id" TEXT NOT NULL DEFAULT 'shop',
    "version" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL,
    "spendPerPoint" DECIMAL(10,2) NOT NULL,
    "tiers" JSONB NOT NULL,
    "rewards" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyProgram_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyMember" (
    "customerId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "LoyaltyMember_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "LoyaltySale" (
    "orderId" UUID NOT NULL,
    "customerId" UUID,
    "spendPerPoint" DECIMAL(10,2) NOT NULL,
    "points" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltySale_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "LoyaltyEntry" (
    "id" SERIAL NOT NULL,
    "customerId" UUID NOT NULL,
    "action" "LoyaltyAction" NOT NULL,
    "points" INTEGER NOT NULL,
    "orderId" UUID,
    "reward" VARCHAR(80),
    "reversesId" INTEGER,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoyaltySale_customerId_idx" ON "LoyaltySale"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyEntry_reversesId_key" ON "LoyaltyEntry"("reversesId");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_customerId_id_idx" ON "LoyaltyEntry"("customerId", "id");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_orderId_idx" ON "LoyaltyEntry"("orderId");

-- AddForeignKey
ALTER TABLE "LoyaltyMember" ADD CONSTRAINT "LoyaltyMember_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltySale" ADD CONSTRAINT "LoyaltySale_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltySale" ADD CONSTRAINT "LoyaltySale_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "LoyaltyMember"("customerId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "LoyaltyMember"("customerId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "LoyaltySale"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "LoyaltyEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyProgram" ADD CONSTRAINT "LoyaltyProgram_singleton" CHECK ("id" = 'shop' AND "spendPerPoint" >= 1);
ALTER TABLE "LoyaltySale" ADD CONSTRAINT "LoyaltySale_values" CHECK ("spendPerPoint" >= 1 AND "points" >= 0);
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_source" CHECK (
    ("action" = 'REDEEM' AND "points" < 0 AND "reward" IS NOT NULL AND "orderId" IS NULL AND "reversesId" IS NULL) OR
    ("action" = 'UNDO' AND "points" > 0 AND "reward" IS NOT NULL AND "orderId" IS NULL AND "reversesId" IS NOT NULL) OR
    ("action" IN ('EARN', 'LINK', 'RESTORE', 'UNLINK', 'REFUND') AND "orderId" IS NOT NULL AND "reward" IS NULL AND "reversesId" IS NULL AND
     (("action" IN ('UNLINK', 'REFUND') AND "points" < 0) OR ("action" IN ('EARN', 'LINK', 'RESTORE') AND "points" > 0)))
);
