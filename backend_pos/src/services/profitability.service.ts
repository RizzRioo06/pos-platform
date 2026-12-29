import { costHistory } from "./costHistory.service";
import { portionCosts } from "./costSnapshot.service";
import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { expenseDateFilter } from "./expense.service";
import { retailMovements } from "./retailCost.service";

type Db = Prisma.TransactionClient;
type Period = { start: string; end: string };
type Product = { name: string; sku: string | null };

function margin(sales: Prisma.Decimal, cost: Prisma.Decimal | null) {
  const gross = cost === null ? null : sales.minus(cost);
  return {
    grossProfit: gross?.toDecimalPlaces(2).toNumber() ?? null,
    marginPercent:
      gross && sales.gt(0) ? gross.times(100).div(sales).toDecimalPlaces(1).toNumber() : null,
  };
}

async function merchandise(db: Db, { start, end }: Period) {
  const rows = await db.$queryRaw<
    (Product & {
      sold: number;
      restocked: number;
      replacements: number;
      netSales: Prisma.Decimal;
      knownCost: Prisma.Decimal;
      unknownUnits: number;
    })[]
  >(Prisma.sql`
    WITH ledger AS (${retailMovements(start, end)})
    SELECT COALESCE((array_agg("soldNameEn" ORDER BY occurred DESC, id DESC))[1], "soldSku", 'Unnamed item') AS name,
      "soldSku" AS sku,
      COALESCE(SUM(units) FILTER (WHERE kind='sale'),0)::float8 AS sold,
      COALESCE(-SUM(units) FILTER (WHERE kind='return'),0)::float8 AS restocked,
      COALESCE(SUM(units) FILTER (WHERE kind='exchange'),0)::float8 AS replacements,
      SUM(sales) AS "netSales", COALESCE(SUM(units*cost),0) AS "knownCost",
      COALESCE(SUM(ABS(units)) FILTER (WHERE cost IS NULL),0)::float8 AS "unknownUnits"
    FROM ledger GROUP BY "menuItemId","soldSku" ORDER BY "netSales" DESC, name, sku, "menuItemId"
  `);
  return rows.map(({ netSales, knownCost, ...row }) => ({
    ...row,
    netSales: netSales.toNumber(),
    knownCost: knownCost.toNumber(),
    ...margin(netSales, row.unknownUnits ? null : knownCost),
  }));
}

// A current one-portion estimate. Reproduce the batch order used by
// consumeFIFO without reserving stock or rewriting older kitchen sales.
async function recipes(db: Db) {
  const rows = await db.$queryRaw<
    (Product & {
      price: Prisma.Decimal;
      ingredients: number;
      missing: number;
      cost: Prisma.Decimal | null;
    })[]
  >(Prisma.sql`
    WITH requested AS (
      SELECT 0 AS seq,id AS menu_id,1 AS units,id AS pool FROM "MenuItem"
      WHERE "isActive" AND "sendToKitchen"
    ), ${portionCosts}
    SELECT m."nameEn" AS name, m.sku, m.price, COUNT(p.ingredient_id)::int AS ingredients,
      (COUNT(p.ingredient_id)-COUNT(p.cost))::int AS missing,
      CASE WHEN COUNT(p.ingredient_id)=COUNT(p.cost) THEN SUM(p.cost) END AS cost
    FROM "MenuItem" m LEFT JOIN portions p ON p.menu_id=m.id
    WHERE m."isActive" AND m."sendToKitchen"
    GROUP BY m.id ORDER BY name,m.id
  `);
  return rows.map(({ price, cost, ...row }) => ({
    ...row,
    price: price.toNumber(),
    cost: cost?.toDecimalPlaces(2).toNumber() ?? null,
    ...margin(price, cost),
  }));
}

// Compare the last receipt in the report with its immediate predecessor,
// even when the latter is outside the period. Never skip a blank quote.
async function supplierCosts(db: Db, { start, end }: Period) {
  const rows = await db.$queryRaw<
    (Product & {
      supplierId: string;
      supplier: string;
      receivedAt: Date;
      previousAt: Date | null;
      cost: Prisma.Decimal | null;
      previousCost: Prisma.Decimal | null;
    })[]
  >(Prisma.sql`
    WITH latest AS (
      SELECT DISTINCT ON (r."supplierId",r."menuItemId",r.sku) r.*
      FROM "ProductReceipt" r
      WHERE r."supplierId" IS NOT NULL AND
        ((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})::date BETWEEN ${start}::date AND ${end}::date
      ORDER BY r."supplierId",r."menuItemId",r.sku,r."createdAt" DESC,r.id DESC
    )
    SELECT l."supplierId", COALESCE(l."supplierName",s.name) AS supplier, l."itemName" AS name,l.sku,
      l."createdAt" AS "receivedAt", l."unitCost" AS cost,
      prior."createdAt" AS "previousAt",prior."unitCost" AS "previousCost"
    FROM latest l JOIN "Supplier" s ON s.id=l."supplierId"
    LEFT JOIN LATERAL (
      SELECT r."createdAt",r."unitCost" FROM "ProductReceipt" r
      WHERE r."supplierId"=l."supplierId" AND r."menuItemId"=l."menuItemId"
        AND r.sku IS NOT DISTINCT FROM l.sku AND (r."createdAt",r.id)<(l."createdAt",l.id)
      ORDER BY r."createdAt" DESC,r.id DESC LIMIT 1
    ) prior ON TRUE
    ORDER BY l."unitCost"-prior."unitCost" DESC NULLS LAST,supplier,name,l.id
  `);
  return rows.map(({ cost, previousCost, ...row }) => {
    const delta = cost !== null && previousCost !== null ? cost.minus(previousCost) : null;
    return {
      ...row,
      cost: cost?.toNumber() ?? null,
      previousCost: previousCost?.toNumber() ?? null,
      change: delta?.toNumber() ?? null,
      percent:
        delta && previousCost?.gt(0)
          ? delta.times(100).div(previousCost).toDecimalPlaces(1).toNumber()
          : null,
    };
  });
}

async function expenses(db: Db, period: Period, prior: Period | null) {
  const group = async ({ start, end }: Period) =>
    db.expense.groupBy({
      by: ["type", "title"],
      where: await expenseDateFilter({ startDateLabel: start, endDateLabel: end }, db),
      _sum: { amount: true },
      _count: true,
    });
  const current = await group(period);
  const previous = prior ? await group(prior) : [];
  const rows = new Map<
    string,
    { type: string; title: string; count: number; amount: number; previous: number | null }
  >();
  for (const [key, groups] of [
    ["amount", current],
    ["previous", previous],
  ] as const) {
    for (const entry of groups) {
      const id = entry.type + ":" + entry.title;
      const row = rows.get(id) ?? {
        type: entry.type,
        title: entry.title,
        count: 0,
        amount: 0,
        previous: prior ? 0 : null,
      };
      row[key] = new Prisma.Decimal(entry._sum.amount ?? 0).toDecimalPlaces(2).toNumber();
      if (key === "amount") row.count = entry._count;
      rows.set(id, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount || a.title.localeCompare(b.title));
}

export async function profitabilityInsights(db: Db, period: Period, prior: Period | null) {
  return {
    history: await costHistory(db, period, prior),
    merchandise: await merchandise(db, period),
    recipes: await recipes(db),
    supplierCosts: await supplierCosts(db, period),
    expenses: await expenses(db, period, prior),
  };
}
