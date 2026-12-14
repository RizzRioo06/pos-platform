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
  const response = await api.get<ApiResponse<ReportSummary>>(
    "/api/v1/reports/summary",
    {
      params: { start, end },
    }
  );
  return response.data.data;
};

export const getSalesTrend = async (params: {
  start: string;
  end: string;
  item?: string;
  itemId?: string;
}) => {
  const response = await api.get<ApiResponse<SalesTrendPoint[]>>(
    "/api/v1/reports/sales-trend",
    {
      params,
    }
  );
  return response.data.data;
};

export const getHourlySales = async (date: string) => {
  const response = await api.get<ApiResponse<HourlySalesPoint[]>>(
    "/api/v1/reports/hourly-sales",
    {
      params: { date },
    }
  );
  return response.data.data;
};

export const getTopItems = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<TopItemReport[]>>(
    "/api/v1/reports/top-items",
    { params: { start, end } },
  );
  return response.data.data;
};

export const getExpensesDetail = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<ExpensesDetail>>(
    "/api/v1/reports/expenses-detail",
    { params: { start, end } },
  );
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
  const response = await api.get<ApiResponse<DailyUsageItem[]>>(
    "/api/v1/reports/daily-usage",
    { params: { date } },
  );
  return response.data.data;
};

export const getStaffConsumptionReport = async (start: string, end: string) => {
  const response = await api.get<ApiResponse<StaffConsumptionReportRow[]>>(
    "/api/v1/reports/staff-consumption",
    { params: { start, end } },
  );
  return response.data.data;
};
