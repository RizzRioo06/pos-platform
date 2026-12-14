CREATE TYPE "TableAvailabilityMode" AS ENUM ('AUTO', 'MANUAL_OPEN', 'MANUAL_CLOSED');

ALTER TABLE "Table"
ADD COLUMN "availabilityMode" "TableAvailabilityMode" NOT NULL DEFAULT 'AUTO';

UPDATE "Table"
SET "availabilityMode" = 'MANUAL_CLOSED'
WHERE "isActive" = false;
