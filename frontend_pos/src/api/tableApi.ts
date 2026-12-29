import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { RestaurantTable } from "../types/domain";

export interface TablePayload {
  deliveryLink?: boolean;
  name?: string;
  isActive?: boolean;
  availabilityMode?: RestaurantTable["availabilityMode"];
}

export const listTables = async () => {
  const response = await api.get<ApiResponse<RestaurantTable[]>>(
    "/api/v1/tables",
  );
  return response.data.data;
};

export const getTableById = async (id: string) => {
  const response = await api.get<ApiResponse<RestaurantTable>>(
    `/api/v1/tables/${id}`,
  );
  return response.data.data;
};

export const createTable = async (payload: TablePayload) => {
  const response = await api.post<ApiResponse<RestaurantTable>>(
    "/api/v1/tables",
    payload,
  );
  return response.data.data;
};

export const updateTable = async (id: string, payload: TablePayload) => {
  const response = await api.patch<ApiResponse<RestaurantTable>>(
    `/api/v1/tables/${id}`,
    payload,
  );
  return response.data.data;
};

export const deleteTable = async (id: string) => {
  const response = await api.delete<ApiResponse<RestaurantTable>>(
    `/api/v1/tables/${id}`,
  );
  return response.data.data;
};

export const toggleTableStatus = async (id: string) => {
  const response = await api.patch<ApiResponse<RestaurantTable>>(
    `/api/v1/tables/${id}/toggle`,
  );
  return response.data.data;
};
