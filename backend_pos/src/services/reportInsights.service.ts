import { profitabilityInsights } from "./profitability.service";
import { latestReceiptJoin } from "./retailCost.service";
import { customerInsights } from "./customerInsights.service";
import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { dateRange, shiftDateLabel, shopDateLabel } from "../utils/shopCalendar";
import { getSummary } from "./report.service";
import { localSaleDay, paidSale } from "./salesReporting";

type Valuation = {
  units: number;
  knownValue: number;
  unpricedUnits: number;
  unpricedItems: number;
};

type SalesBySku = { sku: string; name: string; units: number; sales: number };
type CashierRow = {
  name: string;
  payments: number;
  orders: number;
  cash: number;
  promptPay: number;
  card: number;
  gross: number;
};

async function getStockValue(db: Prisma.TransactionClient) {
  // Match the exact SKU used for retail sale cost snapshots. A later receipt
  // with no cost deliberately supersedes a previous priced receipt.
  const [row] = await db.$queryRaw<Valuation[]>(Prisma.sql`
    SELECT COALESCE(SUM(m.stock), 0)::float8 AS units,
      COALESCE(SUM(m.stock * latest."unitCost"), 0)::float8 AS "knownValue",
      COALESCE(SUM(m.stock) FILTER (WHERE latest."unitCost" IS NULL), 0)::float8 AS "unpricedUnits",
      COUNT(*) FILTER (WHERE latest."unitCost" IS NULL)::int AS "unpricedItems"
    FROM "MenuItem" m
    ${latestReceiptJoin}
    WHERE m."isActive" AND m."hasStockTracking" AND NOT m."sendToKitchen" AND m.stock > 0
  `);
  if (!row) throw new Error("Missing inventory valuation");
  return { ...row, totalValue: row.unpricedUnits > 0 ? null : row.knownValue };
}

function getSalesBySku(db: Prisma.TransactionClient, start: string, end: string) {
  return db.$queryRaw<SalesBySku[]>(Prisma.sql`
    SELECT i."soldSku" AS sku,
      (array_agg(COALESCE(i."soldNameEn", i."soldSku") ORDER BY COALESCE(o."paidAt", o."createdAt") DESC, i.id DESC))[1] AS name,
      SUM(i.quantity)::float8 AS units, SUM(i."lineTotal")::float8 AS sales
    FROM "OrderItem" i JOIN "Order" o ON i."orderId" = o.id
    WHERE ${paidSale} AND i.status = 'ACTIVE' AND i."soldSku" IS NOT NULL
      AND ${localSaleDay} BETWEEN ${start}::date AND ${end}::date
    GROUP BY i."soldSku"
    ORDER BY units DESC, sales DESC, sku LIMIT 10
  `);
}

function getCashiers(db: Prisma.TransactionClient, start: string, end: string) {
  // One payment can cover several orders. Attribute by the confirming operator,
  // never the person who created the order. Legacy receipts stay unattributed.
  return db.$queryRaw<CashierRow[]>(Prisma.sql`
    WITH settled AS (
      SELECT COALESCE(o."paymentId",o.id) AS payment, o."splitBillId" AS bill,
        o."paymentMethod" AS method, SUM(o."grandTotal") AS amount, COUNT(*) AS orders
      FROM "Order" o
      WHERE ${paidSale} AND ${localSaleDay} BETWEEN ${start}::date AND ${end}::date
      GROUP BY 1,2,3
    ), collections AS (
      SELECT s.payment, s.method, s.amount, s.orders, a."actorId" AS actor, sp.id IS NOT NULL AS online
      FROM settled s
      LEFT JOIN "StripePayment" sp ON sp.id=s.payment
      LEFT JOIN LATERAL (
        SELECT e."actorId" FROM "AuditEvent" e
        WHERE e."entityType"='Payment' AND e."entityId"=s.payment::text AND e.action='CONFIRMED'
        ORDER BY e."createdAt",e.id LIMIT 1
      ) a ON TRUE WHERE s.bill IS NULL
      UNION ALL
      SELECT t.id, t.method,t.amount,
        CASE WHEN row_number() OVER (PARTITION BY s.bill ORDER BY t.position DESC)=1 THEN s.orders ELSE 0 END,
        t."actorId"::text, t."stripePaymentId" IS NOT NULL
      FROM settled s JOIN "SplitTender" t ON s.bill=t."billId" WHERE t."voidedAt" IS NULL
    )
    SELECT CASE WHEN c.online THEN 'Stripe Sandbox' WHEN c.actor IS NULL THEN 'Unattributed' ELSE COALESCE(u.name,'Former staff') END AS name,
      COUNT(DISTINCT c.payment)::int AS payments, SUM(c.orders)::int AS orders,
      COALESCE(SUM(c.amount) FILTER(WHERE c.method='CASH'),0)::float8 AS cash,
      COALESCE(SUM(c.amount) FILTER(WHERE c.method='PROMPTPAY'),0)::float8 AS "promptPay",
      COALESCE(SUM(c.amount) FILTER(WHERE c.method='CARD'),0)::float8 AS card,
      SUM(c.amount)::float8 AS gross
    FROM collections c LEFT JOIN "User" u ON u.id::text=c.actor
    GROUP BY c.actor,u.name,c.online ORDER BY gross DESC,name,c.actor
  `);
}

export function comparisonPeriod(start: string, end: string) {
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  // PostgreSQL has no year zero. Preserve very early historical ranges without comparison.
  if (days > (Date.parse(start) - Date.parse("0001-01-01")) / 86_400_000) return null;
  return { start: shiftDateLabel(start, -days), end: shiftDateLabel(start, -1) };
}

interface InsightQuery {
  period?: string;
  start?: string;
  end?: string;
}

export function insightPeriod(params: InsightQuery, today: string) {
  switch (params.period) {
    case "today":
      return { start: today, end: today };
    case "weekly":
      return { start: shiftDateLabel(today, -6), end: today };
    case "monthly":
      return { start: today.slice(0, 7) + "-01", end: today };
    case "yearly":
      return { start: today.slice(0, 4) + "-01-01", end: today };
    case "custom":
    case undefined: {
      const range = dateRange(params.start, params.end);
      return { start: range.startDateLabel, end: range.endDateLabel };
    }
    default:
      throw new ApiError(400, "Unknown report period");
  }
}

export async function getReportInsights(params: InsightQuery) {
  const asOf = new Date();
  const today = shopDateLabel(asOf);
  const { start, end } = insightPeriod(params, today);
  const previous = comparisonPeriod(start, end);
  return prisma.$transaction(
    async (db) => {
      const summary = await getSummary({ start, end }, db);
      const prior = previous ? { ...previous, summary: await getSummary(previous, db) } : null;
      return {
        start,
        end,
        asOf: asOf.toISOString(),
        today,
        timeZone: env.SHOP_TIME_ZONE,
        summary,
        prior,
        ...(await customerInsights(db, start, end, previous?.start ?? null, summary.total_orders)),
        profitability: await profitabilityInsights(db, { start, end }, previous),
        valuation: await getStockValue(db),
        topSkus: await getSalesBySku(db, start, end),
        cashiers: await getCashiers(db, start, end),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 },
  );
}
