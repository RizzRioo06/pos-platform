import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { CatalogFields, MenuItem, MenuItemDetails } from "../types/domain";

export interface MenuPayload extends CatalogFields {
  expectedStock?: number | null;
  categoryId: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  descriptionEn?: string | null;
  descriptionMy?: string | null;
  descriptionTh?: string | null;
  price: number;
  boxFeeEnabled?: boolean;
  boxFee?: number;
  imageUrl?: string | null;
  isAvailable?: boolean;
  allowAddOns?: boolean;
  allowModifiers?: boolean;
  hasStockTracking?: boolean;
  stock?: number | null;
  initialStock?: number | null;
}

export const listMenu = async () => {
  const response = await api.get<ApiResponse<MenuItem[]>>("/api/v1/menu");
  return response.data.data;
};

export const listMenuAdmin = async (includeArchived = false) => {
  const response = await api.get<ApiResponse<MenuItem[]>>(
    "/api/v1/menu/admin",
    includeArchived ? { params: { includeArchived } } : undefined,
  );
  return response.data.data;
};

export const getMenuById = async (id: string) => {
  const response = await api.get<ApiResponse<MenuItem>>(`/api/v1/menu/${id}`);
  return response.data.data;
};

export const createMenu = async (payload: MenuPayload) => {
  const response = await api.post<ApiResponse<MenuItem>>("/api/v1/menu", payload);
  return response.data.data;
};

export const updateMenu = async (id: string, payload: MenuPayload) => {
  const response = await api.patch<ApiResponse<MenuItem>>(`/api/v1/menu/${id}`, payload);
  return response.data.data;
};

export const deleteMenu = async (id: string) => {
  const response = await api.delete<ApiResponse<MenuItem>>(`/api/v1/menu/${id}`);
  return response.data.data;
};

export const updateAvailability = async (id: string, isAvailable: boolean) => {
  const response = await api.patch<ApiResponse<MenuItem>>(`/api/v1/menu/${id}/availability`, {
    isAvailable,
  });
  return response.data.data;
};

export const listMenuByCategory = async (categoryId: string) => {
  const response = await api.get<ApiResponse<MenuItem[]>>(`/api/v1/menu/category/${categoryId}`);
  return response.data.data;
};

export const getMenuDetails = async (id: string) => {
  const response = await api.get<ApiResponse<MenuItemDetails>>(`/api/v1/menu/${id}/details`);
  return response.data.data;
};

export const updateMenuItemStock = async (id: string, stock: number) => {
  const response = await api.patch<ApiResponse<MenuItem>>(`/api/v1/menu/${id}/stock`, { stock });
  return response.data.data;
};

export const restockMenuItem = async (id: string) => {
  const response = await api.patch<ApiResponse<MenuItem>>(`/api/v1/menu/${id}/restock`);
  return response.data.data;
};

export const receiveStock = async (
  item: MenuItem,
  reference: string,
  quantity: number,
  supplierId: string | null,
  unitCost: number | null,
) => {
  const response = await api.post<ApiResponse<{ item: MenuItem; duplicate: boolean }>>(
    "/api/v1/menu/" + item.id + "/receipts",
    { reference, quantity, sku: item.sku ?? null, supplierId, unitCost },
  );
  return response.data.data;
};
