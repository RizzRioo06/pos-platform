import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface DailySpecialResponse {
  dayOfWeek: string;
  menuItemId: string;
  menuItem?: {
    id: string;
    nameEn: string;
    nameMy: string;
    nameTh: string;
    price: string | number;
    imageUrl?: string;
    descriptionEn?: string;
    descriptionMy?: string;
    descriptionTh?: string;
    category?: {
      id: string;
      nameEn: string;
    };
  };
}

export const listDailySpecials = async (): Promise<DailySpecialResponse[]> => {
  const { data } = await api.get<ApiResponse<DailySpecialResponse[]>>("/api/v1/specials");
  return data.data;
};

export const getTodaySpecials = async (): Promise<DailySpecialResponse[]> => {
  const { data } = await api.get<ApiResponse<DailySpecialResponse[]>>("/api/v1/specials/today");
  return data.data;
};

export const getItemsByDay = async (dayOfWeek: string): Promise<DailySpecialResponse[]> => {
  const { data } = await api.get<ApiResponse<DailySpecialResponse[]>>(`/api/v1/specials/${dayOfWeek}`);
  return data.data;
};

export const addItemToDay = async (
  dayOfWeek: string,
  menuItemId: string
): Promise<DailySpecialResponse> => {
  const { data } = await api.post<ApiResponse<DailySpecialResponse>>(`/api/v1/specials/${dayOfWeek}`, {
    menuItemId,
  });
  return data.data;
};

export const removeItemFromDay = async (
  dayOfWeek: string,
  menuItemId: string
): Promise<void> => {
  await api.delete(`/api/v1/specials/${dayOfWeek}`, {
    data: { menuItemId },
  });
};
