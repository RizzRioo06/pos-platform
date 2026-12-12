import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { MenuItem, ModifierOption } from "../types/domain";

export interface DailyItemPayload {
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
  categoryId: string;
  mainPrice: number;
  addOnPrice: number;
  modifierGroupId: string;
}

export interface DailyItemResponse {
  menuItem: MenuItem;
  modifierOption: ModifierOption;
}

export const createDailyMenuItem = async (
  payload: DailyItemPayload
): Promise<DailyItemResponse> => {
  const { data } = await api.post<ApiResponse<DailyItemResponse>>(
    "/api/v1/menu/daily",
    payload
  );
  return data.data;
};
