CREATE TABLE "DemoState" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "generation" UUID NOT NULL,
    "seededAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DemoState_pkey" PRIMARY KEY ("id")
);
