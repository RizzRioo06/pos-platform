import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type {
  InventoryBatch,
  InventoryBatchUsage,
  InventoryItem,
  InventoryTransaction,
} from "../types/domain";

export interface InventoryPayload {
  name: string;
  name_mm?: string;
  current_stock: number;
  initial_cost?: number;
  minimum_stock: number;
  unit: string;
}

export interface InventoryUpdatePayload {
  name: string;
  name_mm?: string;
  minimum_stock: number;
  unit: string;
}

export interface RestockPayload {
  ingredientId: string | number;
  quantity: number;
  cost: number;
  note?: string;
}

export interface UsePayload {
  ingredientId: string | number;
  quantity: number;
  note?: string;
}

export interface WastePayload {
  ingredientId: string | number;
  quantity: number;
  note?: string;
}

export const listInventory = async (includeArchived = false) => {
  const response = await api.get<ApiResponse<InventoryItem[]>>(
    "/api/v1/inventory",
    { params: { includeArchived } },
  );
  return response.data.data;
};

export const getInventoryItem = async (id: string | number) => {
  const response = await api.get<ApiResponse<InventoryItem>>(
    `/api/v1/inventory/${id}`,
  );
  return response.data.data;
};

export const createInventoryItem = async (payload: InventoryPayload) => {
  const response = await api.post<ApiResponse<InventoryItem>>(
    "/api/v1/inventory",
    payload,
  );
  return response.data.data;
};

export const updateInventoryItem = async (
  id: string | number,
  payload: InventoryUpdatePayload,
) => {
  const response = await api.patch<ApiResponse<InventoryItem>>(
    `/api/v1/inventory/${id}`,
    payload,
  );
  return response.data.data;
};

export const deleteInventoryItem = async (id: string | number) => {
  const response = await api.delete<
    ApiResponse<{ ingredient: InventoryItem; disposition: "DELETED" | "ARCHIVED" }>
  >(
    `/api/v1/inventory/${id}`,
  );
  return response.data.data;
};

export const restoreInventoryItem = async (id: string | number) => {
  const response = await api.patch<ApiResponse<InventoryItem>>(
    `/api/v1/inventory/${id}/restore`,
  );
  return response.data.data;
};

export const restockInventory = async (payload: RestockPayload) => {
  const response = await api.post<
    ApiResponse<{ ingredient?: InventoryItem; transaction?: unknown } | InventoryItem>
  >("/api/v1/inventory/restock", payload);

  const data = response.data.data;
  if (data && typeof data === "object" && "ingredient" in data) {
    return data.ingredient as InventoryItem;
  }

  return data as InventoryItem;
};

export const useInventory = async (payload: UsePayload) => {
  const response = await api.post<
    ApiResponse<{ ingredient?: InventoryItem; transaction?: unknown } | InventoryItem>
  >("/api/v1/inventory/use", payload);

  const data = response.data.data;
  if (data && typeof data === "object" && "ingredient" in data) {
    return data.ingredient as InventoryItem;
  }

  return data as InventoryItem;
};

export const wasteInventory = async (payload: WastePayload) => {
  const response = await api.post<
    ApiResponse<{ ingredient?: InventoryItem; transaction?: unknown } | InventoryItem>
  >("/api/v1/inventory/waste", payload);

  const data = response.data.data;
  if (data && typeof data === "object" && "ingredient" in data) {
    return data.ingredient as InventoryItem;
  }

  return data as InventoryItem;
};

export const listLowStock = async () => {
  const response = await api.get<ApiResponse<InventoryItem[]>>(
    "/api/v1/inventory/low-stock",
  );
  return response.data.data;
};

export const listIngredientTransactions = async (id: string | number) => {
  const response = await api.get<ApiResponse<InventoryTransaction[]>>(
    `/api/v1/inventory/${id}/transactions`,
  );
  return response.data.data;
};

export const listInventoryBatches = async (filters?: { ingredientId?: string | number }) => {
  const response = await api.get<ApiResponse<InventoryBatch[]>>(
    "/api/v1/inventory/batches",
    { params: filters },
  );
  return response.data.data;
};

export const listInventoryBatchUsages = async (filters?: { ingredientId?: string | number }) => {
  const response = await api.get<ApiResponse<InventoryBatchUsage[]>>(
    "/api/v1/inventory/batch-usages",
    { params: filters },
  );
  return response.data.data;
};
