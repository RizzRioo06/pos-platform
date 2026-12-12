import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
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

type SummaryRow = { revenue: number | null; orders: bigint | number };
type StatisticsRow = { date: string; revenue: number; orders: bigint | number };
type LowStockCountRow = { count: bigint | number };

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const parseDateParam = (value: string, fieldName: string): Date => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, `${fieldName} is invalid`);
  }
  return date;
};

const getDateLabel = (value: string, fieldName: string): string => {
  if (DATE_ONLY_PATTERN.test(value)) {
    return value;
  }

  return parseDateParam(value, fieldName).toISOString().slice(0, 10);
};

const formatDateLabelInTimeZone = (value: Date, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error(`Unable to format date for time zone ${timeZone}`);
  }

  return `${year}-${month}-${day}`;
};

const shiftDateLabel = (dateLabel: string, days: number): string => {
  const [year, month, day] = dateLabel.split("-").map(Number);
  if (!year || !month || !day) {
    throw new ApiError(400, "Invalid date range");
  }

  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

const toNumber = (value: number | bigint | null | undefined): number => Number(value ?? 0);

const getLocalOrderTimestampSql = (alias: string) =>
  Prisma.sql`((${Prisma.raw(alias)}."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})`;

const getLocalOrderDateSql = (alias: string) =>
  Prisma.sql`(${getLocalOrderTimestampSql(alias)})::date`;

const resolveStatisticsRange = (params?: DashboardStatisticsParams) => {
  const todayLabel = formatDateLabelInTimeZone(new Date(), env.SHOP_TIME_ZONE);
  const fromLabel = params?.from ? getDateLabel(params.from, "from") : shiftDateLabel(todayLabel, -6);
  const toLabel = params?.to ? getDateLabel(params.to, "to") : todayLabel;

  if (fromLabel > toLabel) {
    throw new ApiError(400, "from must be before or equal to to");
  }

  return { fromLabel, toLabel };
};

export const getSummary = async (_params?: DashboardDateParams) => {
  const todayLabel = formatDateLabelInTimeZone(new Date(), env.SHOP_TIME_ZONE);
  const cacheKey = getDashboardCacheKey("summary", [todayLabel]);

  return getOrLoadDashboardCache(cacheKey, async () => {
    const [todaySummary, pendingOrders, lowStockCountResult] = await Promise.all([
      prisma.$queryRaw<SummaryRow[]>(Prisma.sql`
        SELECT
          COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue,
          COUNT(*)::bigint AS orders
        FROM "Order" o
        WHERE o."paymentStatus" = 'PAID'
          AND o."status" <> 'CANCELLED'
          AND ${getLocalOrderDateSql("o")} = ${todayLabel}::date
      `),
      prisma.order.count({ where: { status: "OPEN" } }),
      prisma.$queryRaw<LowStockCountRow[]>(Prisma.sql`
        SELECT COUNT(*)::bigint AS count
        FROM "ingredients" i
        WHERE i."is_active" = true
          AND i."current_stock" <= i."minimum_stock"
      `),
    ]);

    const summary = todaySummary[0];
    const lowStockCount = toNumber(lowStockCountResult[0]?.count);

    return {
      todayRevenue: toNumber(summary?.revenue),
      todayOrders: toNumber(summary?.orders),
      pendingOrders,
      lowStockCount,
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
      order.customerName ??
      (order.tableNumber ? `Table ${order.tableNumber}` : null) ??
      "—";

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
        to_char(date_trunc('day', ${getLocalOrderTimestampSql("o")}), 'YYYY-MM-DD') AS date,
        COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue,
        COUNT(*)::bigint AS orders
      FROM "Order" o
      WHERE o."paymentStatus" = 'PAID'
        AND o."status" <> 'CANCELLED'
        AND ${getLocalOrderDateSql("o")} >= ${fromLabel}::date
        AND ${getLocalOrderDateSql("o")} <= ${toLabel}::date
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
