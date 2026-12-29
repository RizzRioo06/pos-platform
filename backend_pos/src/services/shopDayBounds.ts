import type { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import type { dateRange } from "../utils/shopCalendar";

// Let PostgreSQL apply the same zone rules as the sales queries. Resolve each
// midnight separately so a business day can have 23 or 25 hours. Keep the
// timestamp columns untouched in the final filter so indexes remain usable.
export async function shopDayBounds(
  { startDateLabel, endDateLabel }: ReturnType<typeof dateRange>,
  db: Prisma.TransactionClient = prisma,
) {
  const [bounds] = await db.$queryRaw<{ gte: Date; lt: Date }[]>`
    SELECT
      (${startDateLabel}::date::timestamp AT TIME ZONE ${env.SHOP_TIME_ZONE}) AS gte,
      ((${endDateLabel}::date + 1)::timestamp AT TIME ZONE ${env.SHOP_TIME_ZONE}) AS lt
  `;
  if (!bounds) throw new Error("Could not resolve shop day boundaries");
  return bounds;
}
