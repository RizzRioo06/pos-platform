import type { ShopPresentation } from "../shared/presentation";
import type { CustomerOrderType } from "../features/customer/customerTypes";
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

export interface PublicShopSettings extends ShopPresentation {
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

export interface OrderingDefaults {
  stockedProductDefault?: boolean;
  tableOrdering: boolean;
  automaticKitchen: boolean;
  printReceiptByDefault: boolean;
  acceptCash: boolean;
  acceptPromptPay: boolean;
  defaultOrderType: CustomerOrderType;
  defaultDeliveryFee: number;
  defaultBoxFee: number;
  opensAt: string;
  closesAt: string;
}

export interface OrderingSettings extends OrderingDefaults {
  version: number;
}

export type WorkflowSuggestion = Required<
  Pick<
    OrderingDefaults,
    "defaultOrderType" | "tableOrdering" | "automaticKitchen" | "stockedProductDefault"
  >
>;
export type WorkflowName = "restaurant" | "cafe" | "retail" | "mixed";

export interface OrderingConfiguration {
  settings: OrderingSettings;
  previousSettings?: OrderingSettings | null;
  suggestions?: Record<WorkflowName, WorkflowSuggestion>;
  presets: Record<"tableService" | "counterService", OrderingDefaults>;
  timeZone: string;
}

const orderingPath = "/api/v1/settings/ordering";
export async function getOrderingSettings() {
  return (await api.get<ApiResponse<OrderingConfiguration>>(orderingPath)).data.data;
}

export async function updateOrderingSettings(settings: OrderingSettings) {
  return (await api.patch<ApiResponse<OrderingSettings>>(orderingPath, settings)).data.data;
}

export async function getDeliveryFee(sessionId?: string) {
  const response = await api.get<ApiResponse<{ deliveryFee: number }>>(
    "/api/v1/settings/delivery-fee",
    { params: { sessionId } },
  );
  const fee = response.data.data.deliveryFee;
  if (!Number.isFinite(fee) || fee < 0) throw new Error("Invalid delivery fee");
  return fee;
}

export interface ShopSetup {
  checkedAt: string;
  timeZone: string;
  name: string;
  usesDefaultName: boolean;
  workflow: WorkflowName | null;
  ordering: OrderingSettings;
  validOrdering: boolean;
  tables: { total: number; openNow: number; manualClosed: number } | null;
  kitchen: "SCREEN" | "PRINT" | null;
  handoff?: { unpaidDineIn: number; kitchenTickets: number; kitchenPrints: number };
  catalog: {
    categories: number;
    active: number;
    hidden: number;
    offSchedule: number;
    available: number;
    prepared: number;
    soldOut: number;
    paused: number;
    missingPrice: number;
    blockedChoices: number;
    choiceExamples: string[];
    limitedReturns: number;
  };
}

export async function getShopSetup(signal: AbortSignal) {
  const response = await api.get<ApiResponse<ShopSetup>>("/api/v1/settings/setup", {
    signal,
    timeout: 15000,
  });
  return response.data.data;
}
