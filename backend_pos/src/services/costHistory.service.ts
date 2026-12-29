import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { paidSale, nonItemRefunds } from "./salesReporting";

type Period = { start: string; end: string };
type Db = Prisma.TransactionClient;
type Dish = {
  name: string;
  sku: string | null;
  units: number;
  sales: Prisma.Decimal;
  knownCost: Prisma.Decimal;
  legacyUnits: number;
  missingUnits: number;
};
type Usage = {
  kind: "STAFF" | "DAMAGE" | "LOSS" | "WASTE";
  events: number;
  missing: number;
  knownCost: Prisma.Decimal;
};

const money = (n: Prisma.Decimal) => n.toDecimalPlaces(2).toNumber();
function describe(row: Omit<Dish, "name" | "sku">) {
  const profit =
    row.missingUnits || row.legacyUnits || !row.units ? null : row.sales.minus(row.knownCost);
  return {
    ...row,
    sales: money(row.sales),
    knownCost: money(row.knownCost),
    grossProfit: profit === null ? null : money(profit),
    marginPercent:
      profit !== null && row.sales.gt(0)
        ? profit.times(100).div(row.sales).toDecimalPlaces(1).toNumber()
        : null,
  };
}

// Resolve each shop midnight independently. Keep timestamp columns available for indexes.
function bounds({ start, end }: Period) {
  const zone = env.SHOP_TIME_ZONE;
  const first = Prisma.sql`(${start}::date::timestamp AT TIME ZONE ${zone} AT TIME ZONE 'UTC')`;
  const after = Prisma.sql`((${end}::date+1)::timestamp AT TIME ZONE ${zone} AT TIME ZONE 'UTC')`;
  return (column: Prisma.Sql) => Prisma.sql`${column} >= ${first} AND ${column} < ${after}`;
}

async function periodCosts(db: Db, period: Period) {
  const within = bounds(period);
  const rows = await db.$queryRaw<Dish[]>(Prisma.sql`
    SELECT COALESCE((array_agg(COALESCE(i."soldNameEn",i."manualName") ORDER BY COALESCE(o."paidAt",o."createdAt") DESC,i.id DESC))[1],i."soldSku",'Unnamed dish') AS name,
      i."soldSku" AS sku, SUM(i.quantity)::float8 AS units, SUM(i."lineTotal") AS sales,
      COALESCE(SUM(c."totalCost"),0) AS "knownCost",
      COALESCE(SUM(i.quantity) FILTER (WHERE c.id IS NULL),0)::float8 AS "legacyUnits",
      COALESCE(SUM(i.quantity) FILTER (WHERE c.id IS NOT NULL AND c."totalCost" IS NULL),0)::float8 AS "missingUnits"
    FROM "OrderItem" i JOIN "Order" o ON o.id=i."orderId"
    LEFT JOIN "CostSnapshot" c ON c."orderItemId"=i.id
    WHERE ${paidSale} AND i.status='ACTIVE' AND i."sendToKitchen"
      AND ${within(Prisma.sql`COALESCE(o."paidAt",o."createdAt")`)}
    GROUP BY i."menuItemId",i."soldSku",i."manualName"
    ORDER BY sales DESC, name, sku, i."menuItemId"
  `);
  const totals = rows.reduce(
    (sum, row) => ({
      sales: sum.sales.plus(row.sales),
      knownCost: sum.knownCost.plus(row.knownCost),
      units: sum.units + row.units,
      legacyUnits: sum.legacyUnits + row.legacyUnits,
      missingUnits: sum.missingUnits + row.missingUnits,
    }),
    {
      units: 0,
      legacyUnits: 0,
      missingUnits: 0,
      sales: new Prisma.Decimal(0),
      knownCost: new Prisma.Decimal(0),
    },
  );
  // Staff adjustments are the authoritative record, even for untracked dishes.
  // A deletion reverses the original event. Counting STAFF_USE as well would double it.
  const usage = await db.$queryRaw<Usage[]>(Prisma.sql`
    WITH events AS (
      SELECT 'STAFF' AS kind, c."totalCost" AS cost FROM "DishAdjustment" d
        LEFT JOIN "CostSnapshot" c ON c."adjustmentId"=d.id
        WHERE d.reason='STAFF_CONSUMPTION' AND ${within(Prisma.sql`d."createdAt"`)}
      UNION ALL
      SELECT m.kind::text,c."totalCost" FROM "ProductMovement" m
        LEFT JOIN "CostSnapshot" c ON c."movementId"=m.id
        WHERE m.kind IN ('DAMAGE','LOSS') AND ${within(Prisma.sql`m."createdAt"`)}
      UNION ALL
      SELECT 'WASTE',CASE WHEN ABS(SUM(u.quantity)-t.quantity)<0.000001
        THEN SUM(u.total_cost::numeric) END
      FROM inventory_transactions t LEFT JOIN inventory_batch_usages u ON u.inventory_transaction_id=t.id
      WHERE t.type='WASTE' AND ${within(Prisma.sql`t.created_at`)}
      GROUP BY t.id
    ) SELECT kind, COUNT(*)::int AS events, COUNT(*) FILTER(WHERE cost IS NULL)::int AS missing,
      COALESCE(SUM(cost),0) AS "knownCost" FROM events GROUP BY kind ORDER BY kind
  `);
  const [refunds] = await db.$queryRaw<{ amount: Prisma.Decimal }[]>(Prisma.sql`
    SELECT COALESCE(SUM(refund),0) AS amount FROM (${nonItemRefunds}) f
    WHERE ${within(Prisma.sql`f."createdAt"`)}
  `);
  return {
    dishes: rows.map((row) => ({ name: row.name, sku: row.sku, ...describe(row) })),
    summary: {
      kitchen: describe(totals),
      unallocatedRefunds: money(refunds!.amount),
      usage: usage.map((e) => ({ ...e, knownCost: money(e.knownCost) })),
    },
  };
}
export async function costHistory(db: Db, period: Period, prior: Period | null) {
  const current = await periodCosts(db, period);
  return { ...current, prior: prior ? (await periodCosts(db, prior)).summary : null };
}
