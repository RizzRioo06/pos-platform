-- Older payments have no reliable group identifier. Never infer one from a timestamp.
ALTER TABLE "Order" ADD COLUMN "paymentId" UUID;
CREATE INDEX "Order_paymentId_idx" ON "Order"("paymentId");
CREATE INDEX "Order_paidAt_idx" ON "Order"("paidAt");

ALTER TABLE "OrderItem" ADD COLUMN "soldNameEn" TEXT,
    ADD COLUMN "soldNameMy" TEXT, ADD COLUMN "soldNameTh" TEXT;

CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL PRIMARY KEY,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "actorId" TEXT,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AuditEvent_entityType_entityId_createdAt_idx" ON "AuditEvent"("entityType", "entityId", "createdAt");
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");
