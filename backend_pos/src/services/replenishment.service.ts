import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { shiftDateLabel, shopDateLabel } from "../utils/shopCalendar";
import { listTrackedProducts } from "./productStock.service";
import { latestReceiptJoin } from "./retailCost.service";
import { paidSale } from "./salesReporting";

import { midnight, observationDays, purchasingInsights } from "./purchasingInsights";

type Evidence = {
  id: string;
  sendToKitchen: boolean;
  unitsSold: number;
  stockedThroughout: boolean;
  trackedThroughout: boolean;
  unitCost: Prisma.Decimal | null;
  receivedAt: Date | null;
  supplierId: string | null;
  supplierName: string | null;
};

function forecast(row: Evidence, stock: number, available: boolean, averageDays: number | null) {
  // A stockout can hide demand. Use observed sales as a lower bound, and
  // withhold suggestions entirely when the SKU lacks a full tracking window.
  const status =
    stock > 0 && !available
      ? "paused"
      : !row.trackedThroughout
        ? "insufficient"
        : row.unitsSold === 0
          ? "no_sales"
          : !row.stockedThroughout
            ? "stockout"
            : "ready";
  const usable = status === "ready" || status === "stockout";
  return {
    status,
    observationDays,
    daysLeft: stock === 0 ? 0 : usable ? (stock * observationDays) / row.unitsSold : null,
    leadDays: averageDays === null ? null : Math.ceil(averageDays),
  };
}

export async function getReplenishment(now = new Date()) {
  const today = shopDateLabel(now);
  const start = shiftDateLabel(today, -observationDays);
  const end = shiftDateLabel(today, -1);
  return prisma.$transaction(
    async (tx) => {
      const items = await listTrackedProducts(tx);
      const evidence = await tx.$queryRaw<Evidence[]>(Prisma.sql`
      WITH sales AS (
        SELECT i."menuItemId", i."soldSku", SUM(i.quantity)::float8 AS sold
        FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
        WHERE ${paidSale} AND i.status = 'ACTIVE' AND i."trackedAtSale"
          AND COALESCE(o."paidAt", o."createdAt") >= ${midnight(start)}
          AND COALESCE(o."paidAt", o."createdAt") < ${midnight(today)}
        GROUP BY i."menuItemId", i."soldSku"
      )
      SELECT m.id, m."sendToKitchen", COALESCE(sales.sold, 0) AS "unitsSold",
        latest."unitCost", latest."createdAt" AS "receivedAt",
        s.id AS "supplierId", s.name AS "supplierName",
        (previous.after IS NOT NULL AND NOT history.gap) AS "trackedThroughout",
        (COALESCE(previous.after, 0) > 0 AND NOT history.outage AND NOT history.gap) AS "stockedThroughout"
      FROM "MenuItem" m
      LEFT JOIN sales ON sales."menuItemId" = m.id AND sales."soldSku" IS NOT DISTINCT FROM m.sku
      ${latestReceiptJoin}
      LEFT JOIN "Supplier" s ON s.id = latest."supplierId" AND s."isActive"
      LEFT JOIN LATERAL (
        SELECT v.after, v.sku FROM "ProductMovement" v
        WHERE v."menuItemId" = m.id AND v."createdAt" < ${midnight(start)}
        ORDER BY v.id DESC LIMIT 1
      ) previous ON previous.sku IS NOT DISTINCT FROM m.sku
      CROSS JOIN LATERAL (
        SELECT COALESCE(bool_or(v.sku IS DISTINCT FROM m.sku OR v.before IS NULL OR v.after IS NULL), false) AS gap,
               COALESCE(bool_or(v.before <= 0 OR v.after <= 0), false) AS outage
        FROM "ProductMovement" v
        WHERE v."menuItemId" = m.id AND v."createdAt" >= ${midnight(start)}
      ) history
      WHERE m."isActive" AND m."hasStockTracking" AND m.stock IS NOT NULL
    `);
      const purchasing = await purchasingInsights(tx, start, today);
      const leadTimes = new Map(purchasing.suppliers.map((s) => [s.id, s.averageDays]));
      const byId = new Map(evidence.map((row) => [row.id, row]));
      const products = items.map((item) => {
        const row = byId.get(item.id);
        if (!row || item.stock === null) throw new Error("Incomplete stock snapshot");
        const { unitCost, stockedThroughout, trackedThroughout, ...details } = row;
        const averageDays = row.supplierId ? (leadTimes.get(row.supplierId) ?? null) : null;
        return {
          ...item,
          ...details,
          stock: item.stock,
          unitCost: unitCost?.toFixed(2) ?? null,
          stockValue: item.stock === 0 ? "0.00" : (unitCost?.times(item.stock).toFixed(2) ?? null),
          forecast: forecast(row, item.stock, item.isAvailable, averageDays),
          slowMoving:
            trackedThroughout &&
            item.stock > 0 &&
            item.isAvailable &&
            stockedThroughout &&
            row.unitsSold <= 1,
        };
      });
      return { start, end, timeZone: env.SHOP_TIME_ZONE, products, purchasing };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
