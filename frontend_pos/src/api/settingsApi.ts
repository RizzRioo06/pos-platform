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

export interface PublicShopSettings {
  id: string;
  name: string;
  logoUrl: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  websiteUrl: string | null;
  mapLink: string | null;
  facebookLink: string | null;
  lineId: string | null;
  showPublicPrices: boolean;
  guestWifi: { ssid: string; password: string | null } | null;
}

export type ShopSettings = PublicShopSettings;
export interface AdminShopSettings extends Omit<PublicShopSettings, "guestWifi"> {
  taxId: string | null;
  wifiSsid: string | null;
  wifiPassword: string | null;
  publishGuestWifi: boolean;
  receiptHeader: string | null;
  receiptFooter: string | null;
}
export type ReceiptProfile = { isDemo?: boolean } & Pick<
  AdminShopSettings,
  | "name"
  | "logoUrl"
  | "address"
  | "phone"
  | "email"
  | "websiteUrl"
  | "taxId"
  | "receiptHeader"
  | "receiptFooter"
>;
export type UpdateShopSettingsPayload = Partial<Omit<AdminShopSettings, "id" | "showPublicPrices">>;

export const getShopSettings = async () => {
  const response = await api.get<ApiResponse<PublicShopSettings>>("/api/v1/settings/shop");
  return response.data.data;
};
export const getAdminShopSettings = async () => {
  const response = await api.get<ApiResponse<AdminShopSettings>>("/api/v1/settings/shop/admin");
  return response.data.data;
};
export const getReceiptProfile = async () => {
  const response = await api.get<ApiResponse<ReceiptProfile>>("/api/v1/settings/shop/receipt");
  return response.data.data;
};
export const updateShopSettings = async (payload: UpdateShopSettingsPayload) => {
  const response = await api.patch<ApiResponse<AdminShopSettings>>(
    "/api/v1/settings/shop",
    payload,
  );
  return response.data.data;
};
