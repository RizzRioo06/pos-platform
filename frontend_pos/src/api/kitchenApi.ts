import { api } from "./client";
import type { ApiResponse } from "../types/api";

export type KitchenStatus = "NEW" | "PREPARING" | "READY" | "SERVED" | "CANCELLED";
export type KitchenAction = Exclude<KitchenStatus, "CANCELLED"> | "ACKNOWLEDGE";
export type KitchenMode = "PRINT" | "SCREEN";
export interface KitchenName {
  nameEn: string;
  nameMy: string;
  nameTh: string;
}
export interface KitchenItem extends KitchenName {
  id: string;
  quantity: number;
  note: string | null;
  addOns: KitchenName[];
  modifiers: KitchenName[];
}
export interface KitchenTicket {
  id: string;
  orderId: string;
  status: KitchenStatus;
  version: number;
  cancellationPending: boolean;
  createdAt: string;
  updatedAt: string;
  snapshot: {
    isAdditional: boolean;
    orderNumber: string;
    orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
    tableNumber: string | null;
    orderNote: string | null;
    isDemo: boolean;
    items: KitchenItem[];
    cancelledIds?: string[];
  };
  events: { id: string; action: string; actorId: string | null; createdAt: string }[];
}
export interface KitchenBoard {
  mode: KitchenMode;
  modeVersion: number;
  active: KitchenTicket[];
  recent: KitchenTicket[];
}
export interface KitchenSettings {
  mode: KitchenMode;
  version: number;
  pendingPrints: number;
  inFlightPrints: number;
  activeTickets: number;
}
export const getKitchenBoard = async () =>
  (await api.get<ApiResponse<KitchenBoard>>("/api/v1/kitchen/board", { timeout: 10000 })).data.data;
export const getKitchenSettings = async () =>
  (await api.get<ApiResponse<KitchenSettings>>("/api/v1/kitchen/settings")).data.data;
export const changeKitchenMode = async (input: {
  mode: KitchenMode;
  version: number;
  transferPending: boolean;
}) => (await api.patch<ApiResponse<KitchenSettings>>("/api/v1/kitchen/settings", input)).data.data;
export const updateKitchenTicket = async (ticket: KitchenTicket, action: KitchenAction) =>
  (
    await api.patch<ApiResponse<KitchenTicket>>(`/api/v1/kitchen/tickets/${ticket.id}`, {
      version: ticket.version,
      action,
    })
  ).data.data;
