import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { localSaleDay, paidSale } from "./salesReporting";

type Tx = Prisma.TransactionClient;
type BuyerCounts = {
  buyers: number;
  firstTime: number;
  returning: number;
  linkedOrders: number;
  linkedGross: number;
  previousBuyers: number;
  retained: number;
};

type PointTotals = {
  enrollments: number;
  opening: number;
  earned: number;
  adjustments: number;
  redeemed: number;
  restored: number;
  closing: number;
  redemptions: number;
  reversals: number;
};

type RewardRow = { name: string; redemptions: number; reversals: number; pointsSpent: number };

function percentage(part: number, base: number) {
  return base ? Math.round((part * 1000) / base) / 10 : null;
}

// Convert shop midnight to the UTC timestamps stored by Prisma. Compute each
// boundary independently so daylight-saving transitions keep their local day.
function midnight(day: string, following = false) {
  return Prisma.sql`(((${day}::date + ${following ? 1 : 0}::int)::timestamp
    AT TIME ZONE ${env.SHOP_TIME_ZONE}) AT TIME ZONE 'UTC')`;
}

async function buyersForPeriod(
  db: Tx,
  start: string,
  end: string,
  previousStart: string | null,
  paidOrders: number,
) {
  // Group by the current explicit profile link. A table payment can cover many
  // orders for a single customer or orders belonging to different customers.
  const [counts] = await db.$queryRaw<BuyerCounts[]>`
    WITH sales AS (
      SELECT c."customerId", ${localSaleDay} AS day, o."grandTotal" AS amount
      FROM "CustomerOrder" c JOIN "Order" o ON o.id=c."orderId"
      WHERE ${paidSale} AND ${localSaleDay} <= ${end}::date
    ), buyers AS (
      SELECT "customerId", MIN(day) AS first_day,
        COUNT(*) FILTER (WHERE day >= ${start}::date) AS orders,
        SUM(amount) FILTER (WHERE day >= ${start}::date) AS gross,
        BOOL_OR(day >= ${previousStart}::date AND day < ${start}::date) AS previous
      FROM sales GROUP BY "customerId"
    )
    SELECT COUNT(*) FILTER (WHERE orders > 0)::int AS buyers,
      COUNT(*) FILTER (WHERE first_day >= ${start}::date)::int AS "firstTime",
      COUNT(*) FILTER (WHERE orders > 0 AND first_day < ${start}::date)::int AS returning,
      COALESCE(SUM(orders),0)::int AS "linkedOrders",
      COALESCE(SUM(gross),0)::float8 AS "linkedGross",
      COUNT(*) FILTER (WHERE previous)::int AS "previousBuyers",
      COUNT(*) FILTER (WHERE previous AND orders > 0)::int AS retained
    FROM buyers`;
  if (!counts) throw new Error("Missing customer totals");
  return {
    ...counts,
    unlinkedOrders: paidOrders - counts.linkedOrders,
    linkedPercent: percentage(counts.linkedOrders, paidOrders),
    retentionPercent: percentage(counts.retained, counts.previousBuyers),
  };
}

async function loyaltyForPeriod(db: Tx, start: string, end: string) {
  const from = midnight(start);
  const until = midnight(end, true);
  // Keep both sides of reversals on their own activity dates. The closing
  // balance includes paused or archived members and any negative balances.
  const [totals] = await db.$queryRaw<PointTotals[]>`
    WITH ledger AS (
      SELECT action, points, "createdAt" >= ${from} AS current_period
      FROM "LoyaltyEntry" WHERE "createdAt" < ${until}
    )
    SELECT (SELECT COUNT(*)::int FROM "LoyaltyMember"
        WHERE "joinedAt" >= ${from} AND "joinedAt" < ${until}) AS enrollments,
      COALESCE(SUM(points) FILTER (WHERE NOT current_period),0)::float8 AS opening,
      COALESCE(SUM(points) FILTER (WHERE current_period AND action='EARN'),0)::float8 AS earned,
      COALESCE(SUM(points) FILTER (WHERE current_period AND action IN ('REFUND','RESTORE','LINK','UNLINK')),0)::float8 AS adjustments,
      -COALESCE(SUM(points) FILTER (WHERE current_period AND action='REDEEM'),0)::float8 AS redeemed,
      COALESCE(SUM(points) FILTER (WHERE current_period AND action='UNDO'),0)::float8 AS restored,
      COALESCE(SUM(points),0)::float8 AS closing,
      COUNT(*) FILTER (WHERE current_period AND action='REDEEM')::int AS redemptions,
      COUNT(*) FILTER (WHERE current_period AND action='UNDO')::int AS reversals
    FROM ledger`;
  if (!totals) throw new Error("Missing loyalty totals");
  const rewards = await db.$queryRaw<RewardRow[]>`
    SELECT reward AS name,
      COUNT(*) FILTER (WHERE action='REDEEM')::int AS redemptions,
      COUNT(*) FILTER (WHERE action='UNDO')::int AS reversals,
      (-SUM(points))::float8 AS "pointsSpent"
    FROM "LoyaltyEntry"
    WHERE "createdAt" >= ${from} AND "createdAt" < ${until} AND action IN ('REDEEM','UNDO')
    GROUP BY reward ORDER BY redemptions DESC, reversals DESC, reward LIMIT 10`;
  return { ...totals, rewards };
}

export async function customerInsights(
  db: Tx,
  start: string,
  end: string,
  previousStart: string | null,
  paidOrders: number,
) {
  return {
    customers: await buyersForPeriod(db, start, end, previousStart, paidOrders),
    loyalty: await loyaltyForPeriod(db, start, end),
  };
}
