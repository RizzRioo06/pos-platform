import { retailCosts } from "./retailCost.service";
import {
  saleCash,
  saleBank,
  tenderTotals,
  refundLedger,
  localRefundDay,
  localSaleDay,
  localSaleTime,
  paidSale,
} from "./salesReporting";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { dateRange, queryDateLabel, shopDateLabel } from "../utils/shopCalendar";
import { shopDayBounds } from "./shopDayBounds";
import { expenseDay, expenseDateFilter } from "./expense.service";

const buildDateSeries = (startDateLabel: string, endDateLabel: string) => {
  const series: Array<{ date: string; revenue: number }> = [];
  const cursor = new Date(startDateLabel);
  const end = new Date(endDateLabel);
  while (cursor <= end) {
    series.push({ date: cursor.toISOString().slice(0, 10), revenue: 0 });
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

const getExpensesTotal = async (
  range: ReturnType<typeof dateRange>,
  db: Prisma.TransactionClient,
) => {
  const expensesAggregate = await db.expense.aggregate({
    _sum: { amount: true },
    where: await expenseDateFilter(range, db),
  });

  return expensesAggregate._sum.amount ?? 0;
};

const loadSalesSummary = async (start: string, end: string, db: Prisma.TransactionClient) => {
  const [row] = await db.$queryRaw<
    Array<{ revenue: number; discounts: number; orders: number; cash: number; bank: number }>
  >(Prisma.sql`
    SELECT COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue,
           COALESCE(SUM(o."discountAmount"), 0)::float8 AS discounts,
           COUNT(*)::int AS orders,
      ${saleCash} AS cash, ${saleBank} AS bank
    FROM "Order" o ${tenderTotals}
    WHERE ${paidSale} AND ${localSaleDay} BETWEEN ${start}::date AND ${end}::date
  `);
  if (!row) throw new Error("Missing sales summary");
  return row;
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
      OR lower(coalesce(COALESCE(oi."soldNameEn", mi."nameEn"), '')) = lower(${itemFilter})
      OR lower(coalesce(COALESCE(oi."soldNameMy", mi."nameMy"), '')) = lower(${itemFilter})
      OR lower(coalesce(COALESCE(oi."soldNameTh", mi."nameTh"), '')) = lower(${itemFilter})
    )
  `;
};

const loadDailyRevenue = async (rangeStart: string, rangeEnd: string, itemFilter?: string) => {
  if (itemFilter) {
    return prisma.$queryRaw<DailyRevenueRow[]>(Prisma.sql`
      SELECT
        to_char(date_trunc('day', ${localSaleTime}), 'YYYY-MM-DD') AS date,
        COALESCE(SUM(oi."lineTotal"), 0)::float8 AS revenue
      FROM "Order" o
      JOIN "OrderItem" oi ON oi."orderId" = o.id
      LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
      WHERE ${paidSale}
        AND oi."status" = 'ACTIVE'
        AND ${localSaleDay} >= ${rangeStart}::date
        AND ${localSaleDay} <= ${rangeEnd}::date
        AND ${getItemFilterCondition(itemFilter)}
      GROUP BY 1
      ORDER BY 1
    `);
  }

  return prisma.$queryRaw<DailyRevenueRow[]>(Prisma.sql`
    SELECT
      to_char(date_trunc('day', ${localSaleTime}), 'YYYY-MM-DD') AS date,
      COALESCE(SUM(o."grandTotal"), 0)::float8 AS revenue
    FROM "Order" o
    WHERE ${paidSale}
      AND ${localSaleDay} >= ${rangeStart}::date
      AND ${localSaleDay} <= ${rangeEnd}::date
    GROUP BY 1
    ORDER BY 1
  `);
};

const loadHourlySales = async (dateLabel: string) =>
  prisma.$queryRaw<HourlySalesRow[]>(Prisma.sql`
    SELECT
      EXTRACT(HOUR FROM ${localSaleTime})::int AS hour,
      COALESCE(SUM(o."grandTotal"), 0)::float8 AS sales
    FROM "Order" o
    WHERE ${paidSale}
      AND ${localSaleDay} = ${dateLabel}::date
    GROUP BY 1
    ORDER BY 1
  `);

const loadDailyBreakdown = async (rangeStart: string, rangeEnd: string) =>
  prisma.$queryRaw<DailyBreakdownRow[]>(Prisma.sql`
    SELECT
      to_char(date_trunc('day', ${localSaleTime}), 'YYYY-MM-DD') AS date,
      ${saleCash} AS cash, ${saleBank} AS bank
    FROM "Order" o ${tenderTotals}
    WHERE ${paidSale}
      AND ${localSaleDay} >= ${rangeStart}::date
      AND ${localSaleDay} <= ${rangeEnd}::date
    GROUP BY 1
    ORDER BY 1
  `);

const loadTopItems = async (rangeStart: string, rangeEnd: string) =>
  prisma.$queryRaw<TopItemRow[]>(Prisma.sql`
    SELECT
      COALESCE(oi."soldNameEn", mi."nameEn", oi."manualName", 'Manual charge') AS product,
      COALESCE(oi."menuItemId"::text, 'manual:' || COALESCE(oi."manualName", oi.id::text)) AS item_key,
      COALESCE(SUM(oi.quantity), 0)::float8 AS units_sold,
      COALESCE(SUM(oi."lineTotal"), 0)::float8 AS revenue
    FROM "Order" o
    JOIN "OrderItem" oi ON oi."orderId" = o.id
    LEFT JOIN "MenuItem" mi ON mi.id = oi."menuItemId"
    WHERE ${paidSale}
      AND oi."status" = 'ACTIVE'
      AND ${localSaleDay} >= ${rangeStart}::date
      AND ${localSaleDay} <= ${rangeEnd}::date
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
      AND it.created_at < ${rangeEnd}
    GROUP BY i.id, i.name, i.unit
    ORDER BY i.name ASC
  `);

export const getSummary = async (
  params: { start?: string; end?: string },
  db: Prisma.TransactionClient = prisma,
) => {
  const range = dateRange(params.start, params.end);

  const [[adjustments], expenses, sales, retail] = await Promise.all([
    db.$queryRaw<
      Array<{ refunds: number }>
    >(Prisma.sql`SELECT COALESCE(SUM("refund"),0)::float8 AS refunds FROM ${refundLedger}
      WHERE ${localRefundDay}
      BETWEEN ${range.startDateLabel}::date AND ${range.endDateLabel}::date`),
    getExpensesTotal(range, db),
    loadSalesSummary(range.startDateLabel, range.endDateLabel, db),
    retailCosts(range.startDateLabel, range.endDateLabel, db),
  ]);

  const refunds = adjustments?.refunds ?? 0;
  const netSales = new Prisma.Decimal(sales.revenue).minus(refunds);
  const avgOrderValue = sales.orders > 0 ? sales.revenue / sales.orders : 0;
  const cashPercentage =
    sales.revenue > 0 ? Math.round((sales.cash / sales.revenue) * 1000) / 10 : 0;
  const bankPercentage =
    sales.revenue > 0 ? Math.round((sales.bank / sales.revenue) * 1000) / 10 : 0;

  return {
    revenue: sales.revenue,
    discounts: sales.discounts,
    refunds,
    net_sales: netSales.toNumber(),
    retail,
    cash_sales: sales.cash,
    bank_sales: sales.bank,
    cash_percentage: cashPercentage,
    bank_percentage: bankPercentage,
    expenses,
    profit: netSales.minus(expenses).toNumber(),
    total_orders: sales.orders,
    avg_order_value: avgOrderValue,
  };
};

export const getSalesTrend = async (params: {
  start?: string;
  end?: string;
  item?: string;
  itemId?: string;
}) => {
  const range = dateRange(params.start, params.end);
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
  const dateLabel = queryDateLabel(params.date, "date");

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
  const range = dateRange(params.start, params.end);

  const expenses = await prisma.expense.findMany({
    where: await expenseDateFilter(range),
    include: { ingredient: { select: { name: true } } },
    orderBy: { expense_date: "asc" },
  });

  const inventory = expenses
    .filter((e) => e.type === "INVENTORY")
    .map((e) => ({
      date: expenseDay(e),
      name: e.ingredient?.name ?? e.title,
      amount: toNumber(e.amount),
    }));

  const other = expenses
    .filter((e) => e.type === "OTHER")
    .map((e) => ({
      date: expenseDay(e),
      name: e.title,
      amount: toNumber(e.amount),
    }));

  return { inventory, other };
};

export const getDailySalesBreakdown = async (params: { start?: string; end?: string }) => {
  const range = dateRange(params.start, params.end);
  const series = buildDateSeries(range.startDateLabel, range.endDateLabel);

  const cashByDate = new Map(series.map((p) => [p.date, 0]));
  const bankByDate = new Map(series.map((p) => [p.date, 0]));

  const rows = await loadDailyBreakdown(range.startDateLabel, range.endDateLabel);

  for (const row of rows) {
    cashByDate.set(row.date, toNumber(row.cash));
    bankByDate.set(row.date, toNumber(row.bank));
  }

  return series.map(({ date }) => {
    const cash = cashByDate.get(date) ?? 0;
    const bank = bankByDate.get(date) ?? 0;
    return { date, cash, bank, total: new Prisma.Decimal(cash).plus(bank).toNumber() };
  });
};

export const getDailyUsage = async (params: { date?: string }) => {
  const day = queryDateLabel(params.date, "date");
  const bounds = await shopDayBounds({ startDateLabel: day, endDateLabel: day });
  const rows = await loadDailyUsage(bounds.gte, bounds.lt);

  return rows.map((row) => ({
    ingredient_id: row.ingredient_id,
    name: row.name,
    unit: row.unit,
    quantity: toNumber(row.quantity),
  }));
};

export const getStaffConsumption = async (params: { start?: string; end?: string }) => {
  const range = dateRange(params.start, params.end);

  const records = await prisma.dishAdjustment.findMany({
    where: {
      reason: "STAFF_CONSUMPTION",
      createdAt: await shopDayBounds(range),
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
      date: shopDateLabel(record.createdAt),
      menuItemId: record.menuItemId,
      menuItem: record.menuItem.nameEn,
      quantity: record.quantity,
      unitPrice,
      totalPrice: unitPrice * record.quantity,
    };
  });
};

export const getTopItems = async (params: { start?: string; end?: string }) => {
  const range = dateRange(params.start, params.end);

  const rows = await loadTopItems(range.startDateLabel, range.endDateLabel);

  return rows.map((item, index) => ({
    rank: index + 1,
    product: item.product,
    units_sold: toNumber(item.units_sold),
    revenue: toNumber(item.revenue),
  }));
};

// The PDF historically includes all FIFO withdrawals, including waste. Group by
// ingredient identity and use the transaction time, even for split batch usage.
export async function getIngredientUsageSummary(params: { start?: string; end?: string }) {
  const bounds = await shopDayBounds(dateRange(params.start, params.end));
  return prisma.$queryRaw<
    Array<{
      name: string;
      unit: string;
      quantity: number;
      avgUnitCost: number;
      totalCost: number;
    }>
  >(Prisma.sql`
    SELECT i.name, i.unit, SUM(u.quantity)::float8 AS quantity,
      COALESCE(SUM(u.total_cost) / NULLIF(SUM(u.quantity), 0), 0)::float8 AS "avgUnitCost",
      SUM(u.total_cost)::float8 AS "totalCost"
    FROM inventory_batch_usages u
    JOIN inventory_transactions t ON t.id = u.inventory_transaction_id
    JOIN ingredients i ON i.id = t.ingredient_id
    WHERE t.created_at >= ${bounds.gte} AND t.created_at < ${bounds.lt}
    GROUP BY i.id, i.name, i.unit
    ORDER BY i.name, i.id
  `);
}
