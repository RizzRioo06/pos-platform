import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { shiftDateLabel } from "../utils/shopCalendar";

export const observationDays = 30;

// Prisma stores UTC timestamps without a zone. Apply bounds at shop midnight.
export function midnight(day: string) {
  return Prisma.sql`(${day}::date::timestamp AT TIME ZONE ${env.SHOP_TIME_ZONE} AT TIME ZONE 'UTC')`;
}

type SupplierRow = {
  id: string;
  name: string;
  isActive: boolean;
  currentOrders: number;
  previousOrders: number;
  currentUnits: number;
  previousUnits: number;
  currentValue: Prisma.Decimal;
  previousValue: Prisma.Decimal;
  receivedUnits: number;
  openUnits: number;
  closedShortUnits: number;
  completedOrders: number;
  timedOrders: number;
  averageDays: number | null;
};

export async function purchasingInsights(
  db: Prisma.TransactionClient,
  start: string,
  today: string,
) {
  const previousStart = shiftDateLabel(start, -observationDays);
  // Group receipts per line and lines per order BEFORE computing totals. Multiple
  // shipments must neither multiply commitments nor overweight a supplier's mean.
  const rows = await db.$queryRaw<SupplierRow[]>(Prisma.sql`
    WITH orders AS (
      SELECT p.id, p."supplierId", p."createdAt" >= ${midnight(start)} AS recent,
        p."closedAt" IS NOT NULL AS closed,
        SUM(l.quantity) AS units, SUM(l.received) AS received,
        SUM(l.quantity * l."unitCost") AS value,
        CASE WHEN bool_and(l.quantity = l.received AND COALESCE(d.delivered, 0) = l.quantity
                           AND d.first_at >= p."createdAt")
          THEN ((MAX(d.last_at) AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})::date
             - ((p."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})::date
        END AS days
      FROM "PurchaseOrder" p
      JOIN "PurchaseLine" l ON l."purchaseOrderId" = p.id
      LEFT JOIN LATERAL (
        SELECT SUM(r.quantity) AS delivered, MIN(r."createdAt") AS first_at, MAX(r."createdAt") AS last_at
        FROM "ProductReceipt" r WHERE r."purchaseLineId" = l.id
      ) d ON TRUE
      WHERE p."createdAt" >= ${midnight(previousStart)} AND p."createdAt" < ${midnight(today)}
      GROUP BY p.id
    )
    SELECT s.id, s.name, s."isActive",
      COUNT(*) FILTER (WHERE recent)::int AS "currentOrders",
      COUNT(*) FILTER (WHERE NOT recent)::int AS "previousOrders",
      SUM(CASE WHEN recent THEN units ELSE 0 END)::float8 AS "currentUnits",
      SUM(CASE WHEN recent THEN 0 ELSE units END)::float8 AS "previousUnits",
      SUM(CASE WHEN recent THEN value ELSE 0 END) AS "currentValue",
      SUM(CASE WHEN recent THEN 0 ELSE value END) AS "previousValue",
      SUM(received)::float8 AS "receivedUnits",
      SUM(CASE WHEN closed THEN 0 ELSE units - received END)::float8 AS "openUnits",
      SUM(CASE WHEN closed THEN units - received ELSE 0 END)::float8 AS "closedShortUnits",
      COUNT(*) FILTER (WHERE units = received)::int AS "completedOrders",
      COUNT(days)::int AS "timedOrders", AVG(days)::float8 AS "averageDays"
    FROM orders JOIN "Supplier" s ON s.id = orders."supplierId"
    GROUP BY s.id ORDER BY s.name, s.id
  `);
  return {
    previousStart,
    previousEnd: shiftDateLabel(start, -1),
    suppliers: rows.map((row) => ({
      ...row,
      currentValue: row.currentValue.toFixed(2),
      previousValue: row.previousValue.toFixed(2),
    })),
  };
}
