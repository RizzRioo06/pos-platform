import { Prisma, type OrderItem } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { localSaleDay, paidSale } from "./salesReporting";

// Queries alias MenuItem as m. Keep planning and report valuation in sync.
export const latestReceiptJoin = Prisma.sql`LEFT JOIN LATERAL (
      SELECT r."unitCost", r."supplierId", r."createdAt" FROM "ProductReceipt" r
      WHERE r."menuItemId" = m.id AND r.sku IS NOT DISTINCT FROM m.sku
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT 1
    ) latest ON TRUE`;

// Use the latest receipt for this exact item and SKU. A blank cost stays unknown.
export async function latestUnitCost(
  tx: Prisma.TransactionClient,
  menuItemId: string,
  sku: string | null,
) {
  const latest = await tx.productReceipt.findFirst({
    where: { menuItemId, sku },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { unitCost: true },
  });
  return latest?.unitCost ?? null;
}
export async function snapshotRetailCost(tx: Prisma.TransactionClient, line: OrderItem) {
  if (!line.trackedAtSale || line.sendToKitchen || !line.menuItemId) return;
  const unitCost = await latestUnitCost(tx, line.menuItemId, line.soldSku);
  await tx.retailSaleCost.create({ data: { orderItemId: line.id, unitCost } });
}

// Attribute exchanges to the original sold line. Its refund, returned stock
// and replacement cost can occur in a later reporting period.
export function retailMovements(start: string, end: string) {
  const returnedInPeriod = Prisma.sql`((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})::date BETWEEN ${start}::date AND ${end}::date`;
  return Prisma.sql`
    SELECT i."menuItemId", i."soldSku", i."soldNameEn", i.id,
      COALESCE(o."paidAt", o."createdAt") AS occurred, 'sale' AS kind,
      i."lineTotal" AS sales, i.quantity AS units, c."unitCost" AS cost
    FROM "OrderItem" i JOIN "Order" o ON o.id=i."orderId"
    LEFT JOIN "RetailSaleCost" c ON c."orderItemId"=i.id
    WHERE ${paidSale} AND i.status='ACTIVE' AND i."trackedAtSale" AND NOT i."sendToKitchen"
      AND ${localSaleDay} BETWEEN ${start}::date AND ${end}::date
    UNION ALL
    SELECT i."menuItemId", i."soldSku", i."soldNameEn", i.id, r."createdAt", 'return',
      -r.refund, CASE WHEN r.restocked THEN -r.quantity ELSE 0 END, c."unitCost"
    FROM "RetailReturn" r JOIN "OrderItem" i ON i.id=r."orderItemId"
    LEFT JOIN "RetailSaleCost" c ON c."orderItemId"=r."orderItemId"
    WHERE ${returnedInPeriod}
    UNION ALL
    SELECT i."menuItemId", i."soldSku", i."soldNameEn", i.id, r."createdAt", 'exchange',
      0, r.quantity, r."replacementCost"
    FROM "RetailReturn" r JOIN "OrderItem" i ON i.id=r."orderItemId"
    WHERE r."replacementSku" IS NOT NULL AND ${returnedInPeriod}`;
}

type CostSummary = { sales: number; knownCost: number; unknownUnits: number; movements: number };
export async function retailCosts(
  start: string,
  end: string,
  db: Prisma.TransactionClient = prisma,
) {
  const [row] = await db.$queryRaw<CostSummary[]>(Prisma.sql`
    WITH movements AS (${retailMovements(start, end)})
    SELECT COALESCE(sum(sales),0)::float8 AS sales, COALESCE(sum(units*cost),0)::float8 AS "knownCost",
      COALESCE(sum(abs(units)) FILTER(WHERE cost IS NULL),0)::float8 AS "unknownUnits", count(*)::float8 AS movements
    FROM movements`);
  if (!row?.movements) return null;
  return {
    ...row,
    estimatedGrossProfit: row.unknownUnits
      ? null
      : new Prisma.Decimal(row.sales).minus(row.knownCost).toNumber(),
  };
}
