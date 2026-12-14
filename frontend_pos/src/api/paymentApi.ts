import { isAxiosError } from "axios";
import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { Order } from "../types/domain";

interface ConfirmPaymentPayload {
  paymentMethod: "CASH" | "PROMPTPAY";
  receivedAmount?: number;
  paymentNote?: string;
}

export interface OrderGroupPaymentResult {
  orderIds: string[];
  orders: Order[];
  totalAmount: number;
  paymentMethod: "CASH" | "PROMPTPAY";
  paidAt: string;
  receivedAmount: number | null;
  changeAmount: number;
  paymentNote: string | null;
}

export interface OrderGroupPaymentReview {
  orders: Order[];
  totalAmount: number;
}

export const getOrderGroupPaymentReview = async (orderId: string, signal?: AbortSignal) => {
  const response = await api.get<ApiResponse<OrderGroupPaymentReview>>(
    `/api/v1/payments/${encodeURIComponent(orderId)}/review`,
    { signal },
  );
  return response.data.data;
};

export const paymentReviewIsStale = (error: unknown) => {
  if (!isAxiosError<{ code?: string }>(error)) return false;
  return ["PAYMENT_GROUP_CHANGED", "PAYMENT_ALREADY_PROCESSED", "PAYMENT_ORDER_NOT_FOUND"].includes(
    error.response?.data?.code ?? "",
  );
};

export const confirmOrderGroupPayment = async (
  orderIds: string[],
  payload: ConfirmPaymentPayload & { expectedTotal?: number },
) => {
  const response = await api.patch<ApiResponse<OrderGroupPaymentResult>>(
    "/api/v1/payments/confirm",
    { orderIds, ...payload },
  );
  return response.data.data;
};

export const confirmPayment = async (orderNumber: string, payload: ConfirmPaymentPayload) => {
  const response = await api.patch<ApiResponse<Order>>(
    `/api/v1/payments/${orderNumber}/confirm`,
    payload,
  );
  return response.data.data;
};

export const getPayment = async (orderNumber: string) => {
  const response = await api.get<ApiResponse<Order>>(`/api/v1/payments/${orderNumber}`);
  return response.data.data;
};
