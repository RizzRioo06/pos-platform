import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { Category } from "../types/domain";

export interface CategoryPayload {
  scheduledOnly?: boolean;
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
  description?: string | null;
  isActive?: boolean;
  orderIndex?: number;
}

export const listCategories = async () => {
  const response = await api.get<ApiResponse<Category[]>>("/api/v1/categories");
  return response.data.data;
};

export const createCategory = async (payload: CategoryPayload) => {
  const response = await api.post<ApiResponse<Category>>(
    "/api/v1/categories",
    payload,
  );
  return response.data.data;
};

export const updateCategory = async (id: string, payload: CategoryPayload) => {
  const response = await api.patch<ApiResponse<Category>>(
    `/api/v1/categories/${id}`,
    payload,
  );
  return response.data.data;
};

export const deleteCategory = async (id: string) => {
  const response = await api.delete<ApiResponse<Category>>(
    `/api/v1/categories/${id}`,
  );
  return response.data.data;
};
