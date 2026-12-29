import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type {
  DailySalesPoint,
  DailyUsageItem,
  ExpensesDetail,
  HourlySalesPoint,
  ReportSummary,
  SalesTrendPoint,
  StaffConsumptionReportRow,
  TopItemReport,
} from "../types/domain";

export const getReportSummary = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<ReportSummary>>("/api/v1/reports/summary", {
    params: { start, end },
  });
  return response.data.data;
};

export const getSalesTrend = async (params: {
  start: string;
  end: string;
  item?: string;
  itemId?: string;
}) => {
  const response = await api.get<ApiResponse<SalesTrendPoint[]>>("/api/v1/reports/sales-trend", {
    params,
  });
  return response.data.data;
};

export const getHourlySales = async (date: string) => {
  const response = await api.get<ApiResponse<HourlySalesPoint[]>>("/api/v1/reports/hourly-sales", {
    params: { date },
  });
  return response.data.data;
};

export const getTopItems = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<TopItemReport[]>>("/api/v1/reports/top-items", {
    params: { start, end },
  });
  return response.data.data;
};

export const getExpensesDetail = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<ExpensesDetail>>("/api/v1/reports/expenses-detail", {
    params: { start, end },
  });
  return response.data.data;
};

export const getDailySalesBreakdown = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<DailySalesPoint[]>>(
    "/api/v1/reports/daily-sales-breakdown",
    { params: { start, end } },
  );
  return response.data.data;
};

export const getDailyUsage = async (date: string) => {
  const response = await api.get<ApiResponse<DailyUsageItem[]>>("/api/v1/reports/daily-usage", {
    params: { date },
  });
  return response.data.data;
};

export const getStaffConsumptionReport = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<StaffConsumptionReportRow[]>>(
    "/api/v1/reports/staff-consumption",
    { params: { start, end } },
  );
  return response.data.data;
};

interface IngredientUsageSummaryRow {
  name: string;
  unit: string;
  quantity: number;
  avgUnitCost: number;
  totalCost: number;
}

export async function getIngredientUsageSummary(start: string, end: string) {
  const response = await api.get<ApiResponse<IngredientUsageSummaryRow[]>>(
    "/api/v1/reports/ingredient-usage",
    { params: { start, end } },
  );
  return response.data.data;
}

export type ReportPeriod = "today" | "weekly" | "monthly" | "yearly" | "custom";
export type InsightRequest =
  | { period: Exclude<ReportPeriod, "custom"> }
  | { period: "custom"; start: string; end: string };
export interface CustomerMetrics {
  buyers: number;
  firstTime: number;
  returning: number;
  previousBuyers: number;
  retained: number;
  retentionPercent: number | null;
  linkedOrders: number;
  unlinkedOrders: number;
  linkedPercent: number | null;
  linkedGross: number;
}

export interface LoyaltyMetrics {
  enrollments: number;
  opening: number;
  earned: number;
  adjustments: number;
  redeemed: number;
  restored: number;
  closing: number;
  redemptions: number;
  reversals: number;
  rewards: { name: string; redemptions: number; reversals: number; pointsSpent: number }[];
}

interface CostedItem {
  name: string;
  sku: string | null;
  grossProfit: number | null;
  marginPercent: number | null;
}
export interface KitchenCost {
  units: number;
  sales: number;
  knownCost: number;
  legacyUnits: number;
  missingUnits: number;
  grossProfit: number | null;
  marginPercent: number | null;
}
export interface CostPeriod {
  kitchen: KitchenCost;
  unallocatedRefunds: number;
  usage: {
    kind: "STAFF" | "WASTE" | "DAMAGE" | "LOSS";
    events: number;
    missing: number;
    knownCost: number;
  }[];
}
export interface Profitability {
  history?: {
    dishes: (KitchenCost & { name: string; sku: string | null })[];
    summary: CostPeriod;
    prior: CostPeriod | null;
  };
  merchandise: (CostedItem & {
    sold: number;
    restocked: number;
    replacements: number;
    netSales: number;
    knownCost: number;
    unknownUnits: number;
  })[];
  recipes: (CostedItem & {
    price: number;
    ingredients: number;
    missing: number;
    cost: number | null;
  })[];
  supplierCosts: {
    supplierId: string;
    supplier: string;
    name: string;
    sku: string | null;
    receivedAt: string;
    previousAt: string | null;
    cost: number | null;
    previousCost: number | null;
    change: number | null;
    percent: number | null;
  }[];
  expenses: {
    type: "INVENTORY" | "OTHER";
    title: string;
    count: number;
    amount: number;
    previous: number | null;
  }[];
}

export interface ReportInsights {
  profitability?: Profitability;
  customers?: CustomerMetrics;
  loyalty?: LoyaltyMetrics;
  start: string;
  end: string;
  timeZone: string;
  asOf: string;
  today: string;
  summary: ReportSummary;
  prior: { start: string; end: string; summary: ReportSummary } | null;
  valuation: {
    units: number;
    knownValue: number;
    unpricedUnits: number;
    unpricedItems: number;
    totalValue: number | null;
  };
  topSkus: { sku: string; name: string; units: number; sales: number }[];
  cashiers: {
    name: string;
    payments: number;
    orders: number;
    cash: number;
    promptPay: number;
    card: number;
    gross: number;
  }[];
}

export async function getReportInsights(params: InsightRequest, signal: AbortSignal) {
  const { data } = await api.get<ApiResponse<ReportInsights>>("/api/v1/reports/insights", {
    params,
    signal,
  });
  const report = data.data;
  // Prisma decimals for the expense aggregate arrive as strings.
  report.summary.expenses = Number(report.summary.expenses);
  if (report.prior) report.prior.summary.expenses = Number(report.prior.summary.expenses);
  return report;
}
