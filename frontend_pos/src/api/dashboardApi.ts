import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { DashboardStatistic, DashboardSummary, RecentOrder } from "../types/domain";

export const getSummary = async () => {
  const response = await api.get<ApiResponse<DashboardSummary>>(
    "/api/v1/dashboard/summary",
  );
  return response.data.data;
};

export const getRecentOrders = async (limit = 13) => {
  const response = await api.get<ApiResponse<RecentOrder[]>>(
    "/api/v1/dashboard/recent-orders",
    { params: { limit } },
  );
  return response.data.data;
};

export const getStatistics = async () => {
  const response = await api.get<ApiResponse<DashboardStatistic[]>>(
    "/api/v1/dashboard/statistics",
  );
  return response.data.data;
};
