CREATE TABLE "CustomerProfile" (
    "id" UUID NOT NULL PRIMARY KEY,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(40),
    "phoneKey" VARCHAR(15),
    "email" VARCHAR(254),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "CustomerProfile_phoneKey_key" ON "CustomerProfile"("phoneKey");
CREATE UNIQUE INDEX "CustomerProfile_email_key" ON "CustomerProfile"("email");
CREATE INDEX "CustomerProfile_isActive_name_id_idx" ON "CustomerProfile"("isActive", "name", "id");

CREATE TABLE "CustomerOrder" (
    "id" UUID NOT NULL PRIMARY KEY,
    "customerId" UUID NOT NULL REFERENCES "CustomerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "orderId" UUID NOT NULL REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CustomerOrder_orderId_key" ON "CustomerOrder"("orderId");
CREATE INDEX "CustomerOrder_customerId_idx" ON "CustomerOrder"("customerId");
