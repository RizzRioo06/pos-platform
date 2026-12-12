import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { DishAdjustment } from "../types/domain";

export interface CreateDishAdjustmentPayload {
  menuItemId: string;
  quantity: number;
}

export const listDishAdjustments = async (params?: { start?: string; end?: string }) => {
  const response = await api.get<ApiResponse<DishAdjustment[]>>(
    "/api/v1/dish-adjustments",
    { params },
  );
  return response.data.data;
};

export const listTodayDishAdjustments = async () => {
  const response = await api.get<ApiResponse<DishAdjustment[]>>(
    "/api/v1/dish-adjustments/today",
  );
  return response.data.data;
};

export const createDishAdjustment = async (payload: CreateDishAdjustmentPayload) => {
  const response = await api.post<ApiResponse<DishAdjustment>>(
    "/api/v1/dish-adjustments",
    payload,
  );
  return response.data.data;
};

export const deleteDishAdjustment = async (id: string) => {
  const response = await api.delete<ApiResponse<DishAdjustment>>(
    `/api/v1/dish-adjustments/${id}`,
  );
  return response.data.data;
};
