import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { AddOn, MenuItem, MenuItemAddOnAssignment } from "../types/domain";

export interface AddOnPayload {
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
  price: number;
}

export const listAddOns = async () => {
  const response = await api.get<ApiResponse<AddOn[]>>("/api/v1/addons");
  return response.data.data;
};

export const createAddOn = async (payload: AddOnPayload) => {
  const response = await api.post<ApiResponse<AddOn>>("/api/v1/addons", payload);
  return response.data.data;
};

export const updateAddOn = async (id: string, payload: AddOnPayload) => {
  const response = await api.patch<ApiResponse<AddOn>>(
    `/api/v1/addons/${id}`,
    payload,
  );
  return response.data.data;
};

export const deleteAddOn = async (id: string) => {
  const response = await api.delete<ApiResponse<AddOn>>(`/api/v1/addons/${id}`);
  return response.data.data;
};

export const getMenuItemAddOns = async (menuItemId: string) => {
  const response = await api.get<ApiResponse<MenuItemAddOnAssignment[]>>(
    `/api/v1/addons/menu/${menuItemId}`,
  );
  return response.data.data;
};

export const assignAddOnsToMenuItem = async (
  menuItemId: string,
  addOnIds: string[],
) => {
  const response = await api.put<ApiResponse<MenuItem>>(
    `/api/v1/addons/menu/${menuItemId}`,
    { addOnIds },
  );
  return response.data.data;
};
