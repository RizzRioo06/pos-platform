CREATE TYPE "KitchenMode" AS ENUM ('PRINT', 'SCREEN');
CREATE TYPE "KitchenTicketStatus" AS ENUM ('NEW', 'PREPARING', 'READY', 'SERVED', 'CANCELLED');
ALTER TABLE "ShopSettings" ADD COLUMN "kitchenMode" "KitchenMode" NOT NULL DEFAULT 'PRINT', ADD COLUMN "kitchenModeVersion" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "KitchenTicket" (
  "id" UUID NOT NULL, "orderId" UUID NOT NULL, "sourceKey" TEXT NOT NULL,
  "status" "KitchenTicketStatus" NOT NULL DEFAULT 'NEW', "version" INTEGER NOT NULL DEFAULT 0,
  "cancellationPending" BOOLEAN NOT NULL DEFAULT false, "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KitchenTicket_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "KitchenTicketItem" (
  "id" UUID NOT NULL, "ticketId" UUID NOT NULL, "orderItemId" UUID NOT NULL,
  CONSTRAINT "KitchenTicketItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "KitchenTicketEvent" (
  "id" UUID NOT NULL, "ticketId" UUID NOT NULL, "version" INTEGER NOT NULL,
  "action" TEXT NOT NULL, "actorId" UUID, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KitchenTicketEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KitchenTicket_sourceKey_key" ON "KitchenTicket"("sourceKey");
CREATE INDEX "KitchenTicket_status_createdAt_idx" ON "KitchenTicket"("status", "createdAt");
CREATE INDEX "KitchenTicket_orderId_idx" ON "KitchenTicket"("orderId");
CREATE UNIQUE INDEX "KitchenTicketItem_orderItemId_key" ON "KitchenTicketItem"("orderItemId");
CREATE INDEX "KitchenTicketItem_ticketId_idx" ON "KitchenTicketItem"("ticketId");
CREATE UNIQUE INDEX "KitchenTicketEvent_ticketId_version_key" ON "KitchenTicketEvent"("ticketId", "version");
ALTER TABLE "KitchenTicket" ADD CONSTRAINT "KitchenTicket_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KitchenTicketItem" ADD CONSTRAINT "KitchenTicketItem_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "KitchenTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KitchenTicketItem" ADD CONSTRAINT "KitchenTicketItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KitchenTicketEvent" ADD CONSTRAINT "KitchenTicketEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "KitchenTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
