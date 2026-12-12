import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface ShowcaseSettings {
  showPublicPrices: boolean;
}

export const getShowcaseSettings = async () => {
  const response = await api.get<ApiResponse<ShowcaseSettings>>("/api/v1/settings/showcase");
  return response.data.data;
};

export const updateShowcaseSettings = async (payload: ShowcaseSettings) => {
  const response = await api.patch<ApiResponse<ShowcaseSettings>>(
    "/api/v1/settings/showcase",
    payload,
  );
  return response.data.data;
};

export interface ShopSettings {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  taxId?: string | null;
  wifiSsid?: string | null;
  wifiPassword?: string | null;
  mapLink?: string | null;
  facebookLink?: string | null;
}

export interface UpdateShopSettingsPayload {
  name: string;
  address?: string | null;
  phone?: string | null;
  taxId?: string | null;
  wifiSsid?: string | null;
  wifiPassword?: string | null;
  mapLink?: string | null;
  facebookLink?: string | null;
}

export const getShopSettings = async () => {
  const response = await api.get<ApiResponse<ShopSettings>>("/api/v1/settings/shop");
  return response.data.data;
};

export const updateShopSettings = async (payload: UpdateShopSettingsPayload) => {
  const response = await api.patch<ApiResponse<ShopSettings>>("/api/v1/settings/shop", payload);
  return response.data.data;
};
