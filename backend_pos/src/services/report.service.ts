import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";

const startOfDay = (value: Date): Date => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

const endOfDay = (value: Date): Date => {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
};

const parseDateParam = (value: string, fieldName: string): Date => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, `${fieldName} is invalid`);
  }
  return date;
};

const requireQueryDate = (value: string | undefined, fieldName: string): Date => {
  if (!value) {
    throw new ApiError(400, `${fieldName} is required`);
  }
  return parseDateParam(value, fieldName);
};

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const getDateLabel = (value: string, fieldName: string): string => {
  if (DATE_ONLY_PATTERN.test(value)) {
    return value;
  }

  const date = parseDateParam(value, fieldName);
  return date.toISOString().slice(0, 10);
};

const resolveDateRange = (start?: string, end?: string) => {
  const startDate = requireQueryDate(start, "start");
  const endDate = requireQueryDate(end, "end");
  const startValue = start ?? "";
  const endValue = end ?? "";

  const rangeStart = startOfDay(startDate);
  const rangeEnd = endOfDay(endDate);

  if (rangeStart > rangeEnd) {
    throw new ApiError(400, "start must be before or equal to end");
  }

  return {
    start: rangeStart,
    end: rangeEnd,
    startDateLabel: getDateLabel(startValue, "start"),
    endDateLabel: getDateLabel(endValue, "end"),
  };
};

const buildDateSeries = (startDateLabel: string, endDateLabel: string) => {
  const series: Array<{ date: string; revenue: number }> = [];
  const startParts = startDateLabel.split("-").map(Number);
  const endParts = endDateLabel.split("-").map(Number);
  if (startParts.length !== 3 || endParts.length !== 3) {
    throw new ApiError(400, "Invalid date range");
  }
  const [startYear, startMonth, startDay] = startParts as [number, number, number];
  const [endYear, endMonth, endDay] = endParts as [number, number, number];
  const cursor = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  const end = new Date(Date.UTC(endYear, endMonth - 1, endDay));

  while (cursor <= end) {
    const year = cursor.getUTCFullYear();
    const month = String(cursor.getUTCMonth() + 1).padStart(2, "0");
    const day = String(cursor.getUTCDate()).padStart(2, "0");
    series.push({ date: `${year}-${month}-${day}`, revenue: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return series;
};

const buildHourlySeries = () => {
  const hours: Array<{ hour: string; sales: number }> = [];

  for (let hour = 0; hour < 24; hour += 1) {
    const hour12 = hour % 12 === 0 ? 12 : hour % 12;
    const suffix = hour < 12 ? "AM" : "PM";
    hours.push({ hour: `${hour12} ${suffix}`, sales: 0 });
  }

  return hours;
};

const parseItemFilter = (item?: string, itemId?: string) => {
  const normalizedItem = item?.trim();
  const normalizedItemId = itemId?.trim();

  if (normalizedItemId) {
    return normalizedItemId;
  }

  if (!normalizedItem || normalizedItem === "all") {
    return undefined;
  }

  return normalizedItem;
};

const toNumber = (value: unknown): number => Number(value ?? 0);

const isUuid = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const isPaidOrder = {
  paymentStatus: "PAID" as const,
  status: { not: "CANCELLED" as const },
};

const getPaidNonCancelledOrderWhere = (alias: string) => Prisma.sql`
  ${Prisma.raw(alias)}."paymentStatus" = 'PAID'
  AND ${Prisma.raw(alias)}."status" <> 'CANCELLED'
`;

const formatDateKey = (value: Date): string => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getLocalOrderTimestampSql = (alias: string) =>
  Prisma.sql`((${Prisma.raw(alias)}."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${env.SHOP_TIME_ZONE})`;

const getLocalOrderDateSql = (alias: string) =>
  Prisma.sql`(${getLocalOrderTimestampSql(alias)})::date`;

const getExpensesTotal = async (start: Date, end: Date) => {
  const expensesAggregate = await prisma.expense.aggregate({
    _sum: { amount: true },
    where: {
      expense_date: {
        gte: start,
        lte: end,
      },
    },
  });

  return expensesAggregate._sum.amount ?? 0;
};

const getCompletedOrderTotals = async (start: Date, end: Date) => {
  const [aggregate, totalOrders] = await Promise.all([
    prisma.order.aggregate({
      _sum: { grandTotal: true },
      where: {
        ...isPaidOrder,
        createdAt: { gte: start, lte: end },
      },
    }),
    prisma.order.count({
      where: {
        ...isPaidOrder,
        createdAt: { gte: start, lte: end },
      },
    }),
  ]);

  return {
    revenue: toNumber(aggregate._sum.grandTotal),
    totalOrders,
  };
};

const getPaymentBreakdown = async (start: Date, end: Date) => {
  const rows = await prisma.order.groupBy({
    by: ["paymentMethod"],
    _sum: { grandTotal: true },
    where: {
      ...isPaidOrder,
      createdAt: { gte: start, lte: end },
    },
  });

  const cash = rows.find((row) => row.paymentMethod === "CASH");
  const bank = rows.find((row) => row.paymentMethod === "PROMPTPAY");

  return {
    cashSales: toNumber(cash?._sum.grandTotal),
    bankSales: toNumber(bank?._sum.grandTotal),
  };
};

type DailyRevenueRow = { date: string; revenue: number };
type HourlySalesRow = { hour: number; sales: number };
type DailyBreakdownRow = { date: string; cash: number; bank: number };
type TopItemRow = { product: string; item_key: string; units_sold: number; revenue: number };
type DailyUsageRow = { ingredient_id: number; name: string; unit: string; quantity: number };

const getItemFilterCondition = (itemFilter: string) => {
  if (isUuid(itemFilter)) {
    return Prisma.sql`oi."menuItemId" = ${itemFilter}`;
  }

  return Prisma.sql`
    (
      lower(coalesce(oi."manualName", '')) = lower(${itemFilter})
      OR lower(coalesce(mi."nameEn", '')) = lower(${itemFilter})
      OR lower(coalesce(mi."nameMy", '')) = lower(${itemFilter})
      OR lower(coalesce(mi."nameTh", '')) = lower(${itemFilter})
    )
  `;
};

const loadDailyRevenue = async (
  rangeStart: string,
  rangeEnd: string,
  itemFilter?: string,
) => {
  if (itemFilter) {
    return prisma.$queryRaw<DailyRevenueRow[]>(Prisma.sql`
      SELECT
        to_char(date_trunc('day', ${getLocalOrderTimestampSql("o")}), 'YYYY-MM-DD') AS date,
        COALESCE(SUM(oi."lineTotal"), 0)::float8 AS revenue
      FROM "Order" o
      JOIN "OrderItem" oi ON oi."orderId" = o.id
      LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
      WHERE ${getPaidNonCancelledOrderWhere("o")}
        AND oi."status" = 'ACTIVE'
        AND ${getLocalOrderDateSql("o")} >= ${rangeStart}::date
        AND ${getLocalOrderDateSql("o")} <= ${rangeEnd}::date
        AND ${getItemFilterCondition(itemFilter)}
      GROUP BY 1
      ORDER BY 1
    `);
  }

  return prisma.$queryRaw<DailyRevenueRow[]>(Prisma.sql`
    SELECT
      to_char(date_trunc('day', ${getLocalOrderTimestampSql("o")}), 'YYYY-MM-DD') AS date,
      COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue
    FROM "Order" o
    WHERE ${getPaidNonCancelledOrderWhere("o")}
      AND ${getLocalOrderDateSql("o")} >= ${rangeStart}::date
      AND ${getLocalOrderDateSql("o")} <= ${rangeEnd}::date
    GROUP BY 1
    ORDER BY 1
  `);
};

const loadHourlySales = async (dateLabel: string) =>
  prisma.$queryRaw<HourlySalesRow[]>(Prisma.sql`
    SELECT
      EXTRACT(HOUR FROM ${getLocalOrderTimestampSql("o")})::int AS hour,
      COALESCE(SUM(o."grandTotal"), 0)::float8 AS sales
    FROM "Order" o
    WHERE ${getPaidNonCancelledOrderWhere("o")}
      AND ${getLocalOrderDateSql("o")} = ${dateLabel}::date
    GROUP BY 1
    ORDER BY 1
  `);

const loadDailyBreakdown = async (rangeStart: string, rangeEnd: string) =>
  prisma.$queryRaw<DailyBreakdownRow[]>(Prisma.sql`
    SELECT
      to_char(date_trunc('day', ${getLocalOrderTimestampSql("o")}), 'YYYY-MM-DD') AS date,
      COALESCE(SUM(CASE WHEN o."paymentMethod" = 'CASH' THEN o."grandTotal" ELSE 0 END), 0)::float8 AS cash,
      COALESCE(SUM(CASE WHEN o."paymentMethod" = 'PROMPTPAY' THEN o."grandTotal" ELSE 0 END), 0)::float8 AS bank
    FROM "Order" o
    WHERE o."paymentStatus" = 'PAID'
      AND o."status" <> 'CANCELLED'
      AND ${getLocalOrderDateSql("o")} >= ${rangeStart}::date
      AND ${getLocalOrderDateSql("o")} <= ${rangeEnd}::date
    GROUP BY 1
    ORDER BY 1
  `);

const loadTopItems = async (rangeStart: string, rangeEnd: string) =>
  prisma.$queryRaw<TopItemRow[]>(Prisma.sql`
    SELECT
      COALESCE(mi."nameEn", oi."manualName", 'Manual charge') AS product,
      COALESCE(oi."menuItemId"::text, 'manual:' || COALESCE(oi."manualName", oi.id::text)) AS item_key,
      COALESCE(SUM(oi.quantity), 0)::float8 AS units_sold,
      COALESCE(SUM(oi."lineTotal"), 0)::float8 AS revenue
    FROM "Order" o
    JOIN "OrderItem" oi ON oi."orderId" = o.id
    LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
    WHERE ${getPaidNonCancelledOrderWhere("o")}
      AND oi."status" = 'ACTIVE'
      AND ${getLocalOrderDateSql("o")} >= ${rangeStart}::date
      AND ${getLocalOrderDateSql("o")} <= ${rangeEnd}::date
    GROUP BY 1, 2
    ORDER BY units_sold DESC, revenue DESC
    LIMIT 10
  `);

const loadDailyUsage = async (rangeStart: Date, rangeEnd: Date) =>
  prisma.$queryRaw<DailyUsageRow[]>(Prisma.sql`
    SELECT
      i.id AS ingredient_id,
      i.name,
      i.unit,
      COALESCE(SUM(it.quantity), 0)::float8 AS quantity
    FROM inventory_transactions it
    JOIN ingredients i ON i.id = it.ingredient_id
    WHERE it.type = 'USED'
      AND it.created_at >= ${rangeStart}
      AND it.created_at <= ${rangeEnd}
    GROUP BY i.id, i.name, i.unit
    ORDER BY i.name ASC
  `);

export const getSummary = async (params: { start?: string; end?: string }) => {
  const range = resolveDateRange(params.start, params.end);

  const [expenses, orderTotals, paymentBreakdown] = await Promise.all([
    getExpensesTotal(range.start, range.end),
    getCompletedOrderTotals(range.start, range.end),
    getPaymentBreakdown(range.start, range.end),
  ]);

  const avgOrderValue =
    orderTotals.totalOrders > 0 ? orderTotals.revenue / orderTotals.totalOrders : 0;
  const cashPercentage =
    orderTotals.revenue > 0
      ? Math.round((paymentBreakdown.cashSales / orderTotals.revenue) * 1000) / 10
      : 0;
  const bankPercentage =
    orderTotals.revenue > 0
      ? Math.round((paymentBreakdown.bankSales / orderTotals.revenue) * 1000) / 10
      : 0;

  return {
    revenue: orderTotals.revenue,
    cash_sales: paymentBreakdown.cashSales,
    bank_sales: paymentBreakdown.bankSales,
    cash_percentage: cashPercentage,
    bank_percentage: bankPercentage,
    expenses,
    profit: orderTotals.revenue - expenses,
    total_orders: orderTotals.totalOrders,
    avg_order_value: avgOrderValue,
  };
};

export const getSalesTrend = async (params: {
  start?: string;
  end?: string;
  item?: string;
  itemId?: string;
}) => {
  const range = resolveDateRange(params.start, params.end);
  const itemFilter = parseItemFilter(params.item, params.itemId);
  const series = buildDateSeries(range.startDateLabel, range.endDateLabel);
  const revenueByDate = new Map(series.map((point) => [point.date, 0]));

  const rows = await loadDailyRevenue(range.startDateLabel, range.endDateLabel, itemFilter);

  for (const row of rows) {
    revenueByDate.set(row.date, toNumber(row.revenue));
  }

  return series.map((point) => ({
    ...point,
    revenue: revenueByDate.get(point.date) ?? 0,
  }));
};

export const getHourlySales = async (params: { date?: string }) => {
  const dateValue = requireQueryDate(params.date, "date");
  const dateLabel = getDateLabel(params.date ?? dateValue.toISOString(), "date");

  const series = buildHourlySeries();
  const salesByHour = new Map(series.map((point, index) => [index, point.sales]));

  const rows = await loadHourlySales(dateLabel);

  for (const row of rows) {
    salesByHour.set(row.hour, toNumber(row.sales));
  }

  return series.map((point, index) => ({
    ...point,
    sales: salesByHour.get(index) ?? 0,
  }));
};

export const getExpensesDetail = async (params: { start?: string; end?: string }) => {
  const range = resolveDateRange(params.start, params.end);

  const expenses = await prisma.expense.findMany({
    where: { expense_date: { gte: range.start, lte: range.end } },
    include: { ingredient: { select: { name: true } } },
    orderBy: { expense_date: "asc" },
  });

  const inventory = expenses
    .filter((e) => e.type === "INVENTORY")
    .map((e) => ({
      date: formatDateKey(e.expense_date),
      name: e.ingredient?.name ?? e.title,
      amount: toNumber(e.amount),
    }));

  const other = expenses
    .filter((e) => e.type === "OTHER")
    .map((e) => ({
      date: formatDateKey(e.expense_date),
      name: e.title,
      amount: toNumber(e.amount),
    }));

  return { inventory, other };
};

export const getDailySalesBreakdown = async (params: { start?: string; end?: string }) => {
  const range = resolveDateRange(params.start, params.end);
  const series = buildDateSeries(range.startDateLabel, range.endDateLabel);

  const cashByDate = new Map(series.map((p) => [p.date, 0]));
  const bankByDate = new Map(series.map((p) => [p.date, 0]));

  const rows = await loadDailyBreakdown(range.startDateLabel, range.endDateLabel);

  for (const row of rows) {
    cashByDate.set(row.date, toNumber(row.cash));
    bankByDate.set(row.date, toNumber(row.bank));
  }

  return series.map((p) => ({
    date: p.date,
    cash: cashByDate.get(p.date) ?? 0,
    bank: bankByDate.get(p.date) ?? 0,
    total: (cashByDate.get(p.date) ?? 0) + (bankByDate.get(p.date) ?? 0),
  }));
};

export const getDailyUsage = async (params: { date?: string }) => {
  const dateValue = requireQueryDate(params.date, "date");
  const start = startOfDay(dateValue);
  const end = endOfDay(dateValue);

  const rows = await loadDailyUsage(start, end);

  return rows.map((row) => ({
    ingredient_id: row.ingredient_id,
    name: row.name,
    unit: row.unit,
    quantity: toNumber(row.quantity),
  }));
};

export const getStaffConsumption = async (params: { start?: string; end?: string }) => {
  const range = resolveDateRange(params.start, params.end);

  const records = await prisma.dishAdjustment.findMany({
    where: {
      reason: "STAFF_CONSUMPTION",
      createdAt: { gte: range.start, lte: range.end },
    },
    include: {
      menuItem: {
        select: {
          id: true,
          nameEn: true,
          nameMy: true,
          nameTh: true,
          price: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return records.map((record) => {
    const unitPrice = toNumber(record.menuItem.price);
    return {
      date: formatDateKey(record.createdAt),
      menuItemId: record.menuItemId,
      menuItem: record.menuItem.nameEn,
      quantity: record.quantity,
      unitPrice,
      totalPrice: unitPrice * record.quantity,
    };
  });
};

export const getTopItems = async (params: { start?: string; end?: string }) => {
  const range = resolveDateRange(params.start, params.end);

  const rows = await loadTopItems(range.startDateLabel, range.endDateLabel);

  return rows.map((item, index) => ({
    rank: index + 1,
    product: item.product,
    units_sold: toNumber(item.units_sold),
    revenue: toNumber(item.revenue),
  }));
};
