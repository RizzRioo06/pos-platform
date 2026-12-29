import { refundLedger, localRefundDay, localSaleDay, localSaleTime, paidSale } from "./salesReporting";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { shopDateLabel, queryDateLabel, shiftDateLabel } from "../utils/shopCalendar";
import { ApiError } from "../utils/errors";
import { getDashboardCacheKey, getOrLoadDashboardCache } from "./dashboardCache.service";

type DashboardDateParams = {
  from?: string;
  to?: string;
  timezone?: string;
};

type DashboardStatisticsParams = DashboardDateParams & {
  groupBy?: string;
};

type SummaryRow = { refunds: number; revenue: number | null; orders: bigint | number };
type StatisticsRow = { date: string; revenue: number; orders: bigint | number };
type LowStockCountRow = { count: bigint | number; products: bigint | number };

const toNumber = (value: number | bigint | null | undefined): number => Number(value ?? 0);

const resolveStatisticsRange = (params?: DashboardStatisticsParams) => {
  const todayLabel = shopDateLabel(new Date());
  const fromLabel = params?.from
    ? queryDateLabel(params.from, "from")
    : shiftDateLabel(todayLabel, -6);
  const toLabel = params?.to ? queryDateLabel(params.to, "to") : todayLabel;

  if (fromLabel > toLabel) {
    throw new ApiError(400, "from must be before or equal to to");
  }

  return { fromLabel, toLabel };
};

export const getSummary = async (_params?: DashboardDateParams) => {
  const todayLabel = shopDateLabel(new Date());
  const cacheKey = getDashboardCacheKey("summary", ["v3", todayLabel]);

  return getOrLoadDashboardCache(cacheKey, async () => {
    const [todaySummary, pendingOrders, lowStockCountResult] = await Promise.all([
      prisma.$queryRaw<SummaryRow[]>(Prisma.sql`
        SELECT
          COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue,
          COUNT(*)::bigint AS orders,
          (SELECT COALESCE(SUM(refund),0)::float8 FROM ${refundLedger} WHERE ${localRefundDay} = ${todayLabel}::date) AS refunds
        FROM "Order" o
        WHERE ${paidSale}
          AND ${localSaleDay} = ${todayLabel}::date
      `),
      prisma.order.count({ where: { status: "OPEN" } }),
      prisma.$queryRaw<LowStockCountRow[]>(Prisma.sql`
        SELECT COUNT(*)::bigint AS count,
          -- Same low/sold-out rule as the catalog. Only count physical balances.
          (SELECT COUNT(*) FROM "MenuItem" m
           WHERE m."isActive" AND m."hasStockTracking"
             AND m.stock <= CASE WHEN m."initialStock" > 0
               THEN CEIL(m."initialStock" * 0.2) ELSE 5 END) AS products
        FROM "ingredients" i
        WHERE i."is_active" = true
          AND i."current_stock" <= i."minimum_stock"
      `),
    ]);

    const summary = todaySummary[0];
    const lowStockCount = toNumber(lowStockCountResult[0]?.count);

    return {
      shopDay: todayLabel,
      todayRevenue: toNumber(summary?.revenue),
      todayRefunds: toNumber(summary?.refunds),
      todayNetSales: new Prisma.Decimal(toNumber(summary?.revenue))
        .minus(toNumber(summary?.refunds))
        .toNumber(),
      todayOrders: toNumber(summary?.orders),
      pendingOrders,
      lowStockCount,
      lowProductCount: toNumber(lowStockCountResult[0]?.products),
    };
  });
};

export const getRecentOrders = async (limit: number) => {
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new ApiError(400, "limit is invalid");
  }

  const orders = await prisma.order.findMany({
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      items: {
        include: { menuItem: { select: { nameEn: true } } },
      },
    },
  });

  return orders.map((order) => {
    const firstItem = order.items[0]?.menuItem?.nameEn ?? "—";
    const extraCount = order.items.length - 1;
    const itemsSummary = extraCount > 0 ? `${firstItem} +${extraCount} more` : firstItem;

    const customer =
      order.customerName ?? (order.tableNumber ? `Table ${order.tableNumber}` : null) ?? "—";

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      customer,
      itemsSummary,
      amount: Number(order.grandTotal ?? 0),
      status: order.status,
      createdAt: order.createdAt.toISOString(),
    };
  });
};

export const getStatistics = async (params?: DashboardStatisticsParams) => {
  const { fromLabel, toLabel } = resolveStatisticsRange(params);
  const cacheKey = getDashboardCacheKey("statistics", [fromLabel, toLabel]);

  return getOrLoadDashboardCache(cacheKey, async () => {
    const rows = await prisma.$queryRaw<StatisticsRow[]>(Prisma.sql`
      SELECT
        to_char(date_trunc('day', ${localSaleTime}), 'YYYY-MM-DD') AS date,
        COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue,
        COUNT(*)::bigint AS orders
      FROM "Order" o
      WHERE ${paidSale}
        AND ${localSaleDay} >= ${fromLabel}::date
        AND ${localSaleDay} <= ${toLabel}::date
      GROUP BY 1
      ORDER BY 1
    `);

    return rows.map((row) => ({
      date: row.date,
      revenue: toNumber(row.revenue),
      orders: toNumber(row.orders),
    }));
  });
};
