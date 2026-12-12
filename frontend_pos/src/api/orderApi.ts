import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { Order } from "../types/domain";

export interface CreateOrderItemPayload {
  menuItemId: string;
  quantity: number;
  addOnIds?: string[];
  modifierOptionIds?: string[];
  customerNote?: string;
}

export interface CreateOrderPayload {
  orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  tableId?: string | null;
  tableNumber?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  orderNote?: string | null;
  deliveryAddress?: string | null;
  deliverySessionId?: string | null;
  deliverySessionCode?: string | null;
  deliveryFee?: number;
  items: CreateOrderItemPayload[];
}

export type AddOrderItemPayload =
  | {
      type: "MENU_ITEM";
      menuItemId: string;
      quantity: number;
      customerNote?: string | null;
    }
  | {
      type: "CUSTOM";
      name: string;
      quantity: number;
      unitPrice: number;
      reason?: string | null;
      printToKitchen?: boolean;
    };

export interface StockConflict {
  menuItemId: string;
  name?: string;
  requestedQuantity: number;
  availableQuantity: number;
  action: "REDUCE_QUANTITY" | "REMOVE_ITEM";
}

export interface StockConflictResponse {
  success: false;
  code: "STOCK_CONFLICT";
  message?: string;
  stockConflicts: StockConflict[];
}

export interface ListOrdersParams {
  orderType?: string;
  status?: string;
  paymentStatus?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
}

export const listOrders = async (params?: ListOrdersParams) => {
  const response = await api.get<ApiResponse<Order[]>>("/api/v1/orders", { params });
  return response.data.data;
};

export const createOrder = async (payload: CreateOrderPayload, idempotencyKey?: string) => {
  const response = await api.post<ApiResponse<Order>>("/api/v1/orders", payload, {
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  });
  return response.data.data;
};

export const createManualOrder = async (payload: CreateOrderPayload, idempotencyKey?: string) => {
  const response = await api.post<ApiResponse<Order>>("/api/v1/orders/manual", payload, {
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  });
  return response.data.data;
};

export const getOrderById = async (id: string) => {
  const response = await api.get<ApiResponse<Order>>(`/api/v1/orders/${id}`);
  return response.data.data;
};

export const updateOrderStatus = async (id: string, status: string) => {
  const response = await api.patch<ApiResponse<Order>>(`/api/v1/orders/${id}/status`, { status });
  return response.data.data;
};

export const cancelOrder = async (id: string) => {
  const response = await api.patch<ApiResponse<Order>>(`/api/v1/orders/${id}/cancel`);
  return response.data.data;
};

export const cancelOrderItems = async (id: string, orderItemIds: string[]) => {
  const response = await api.patch<ApiResponse<Order>>(`/api/v1/orders/${id}/items/cancel`, {
    orderItemIds,
  });
  return response.data.data;
};

export const addOrderItem = async (id: string, payload: AddOrderItemPayload) => {
  const response = await api.post<ApiResponse<Order>>(`/api/v1/orders/${id}/items`, payload);
  return response.data.data;
};

export const updateOrderDeliveryFee = async (id: string, deliveryFee: number) => {
  const response = await api.patch<ApiResponse<Order>>(`/api/v1/orders/${id}/delivery-fee`, {
    deliveryFee,
  });
  return response.data.data;
};

export const listActiveOrders = async () => {
  const response = await api.get<ApiResponse<Order[]>>("/api/v1/orders/active");
  return response.data.data;
};

export const listPublicActiveTableOrders = async (tableId: string) => {
  const response = await api.get<ApiResponse<Order[]>>("/api/v1/orders/public/active", {
    params: { tableId },
  });
  return response.data.data;
};

export const listPublicOrderStatuses = async (ids: string[]) => {
  if (ids.length === 0) return [];
  const response = await api.get<ApiResponse<Order[]>>("/api/v1/orders/public/status", {
    params: { ids: ids.join(",") },
  });
  return response.data.data;
};

export const listOrdersByDate = async (date: string) => {
  const response = await api.get<ApiResponse<Order[]>>(`/api/v1/orders/date/${date}`);
  return response.data.data;
};
