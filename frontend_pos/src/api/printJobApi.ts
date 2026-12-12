import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { Order } from "../types/domain";

export type PrintJobType = "KITCHEN" | "RECEIPT" | "DELIVERY_SLIP" | "REPRINT";

export type PrintJobStatus =
  | "PENDING"
  | "QUEUED"
  | "DISPATCHED"
  | "RECEIVED"
  | "PRINTING"
  | "PRINTED"
  | "FAILED"
  | "RETRYING"
  | "CANCELLED";

export interface PrintJob {
  id: string;
  orderId: string;
  printerId: string;
  branchId: string;
  printType: PrintJobType;
  payload: Record<string, unknown>;
  status: PrintJobStatus;
  priority: number;
  attemptCount: number;
  maxAttempts: number;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePrintJobPayload {
  orderId: string;
  printType: PrintJobType;
  payload: Record<string, unknown>;
  priority?: number;
  idempotencyKey?: string;
}

export const createPrintJob = async (payload: CreatePrintJobPayload) => {
  const response = await api.post<ApiResponse<PrintJob>>("/api/v1/print-jobs", payload);
  return response.data.data;
};

export interface KitchenReprintPreview {
  orders: Order[];
  previewToken: string;
  expiresAt: string;
}

export interface KitchenReprintRequest {
  intentId: string;
  previewToken: string;
  reason?: string;
  deviceId: string;
  confirmed: true;
  sameSeatingConfirmed: boolean;
  paperSize: "58mm" | "80mm";
  kitchenLanguage: "EN" | "MM";
}

export const previewKitchenReprint = async (orderIds: string[]) =>
  (
    await api.post<ApiResponse<KitchenReprintPreview>>(
      "/api/v1/print-jobs/kitchen-reprints/preview",
      { orderIds },
    )
  ).data.data;

export const submitKitchenReprint = async (request: KitchenReprintRequest) =>
  (await api.post<ApiResponse<PrintJob>>("/api/v1/print-jobs/kitchen-reprints", request)).data.data;

export const closeUnacceptedKitchenReprint = async (request: KitchenReprintRequest) =>
  (
    await api.post<ApiResponse<PrintJob>>(
      "/api/v1/print-jobs/kitchen-reprints/close-unaccepted",
      request,
    )
  ).data.data;

export const getKitchenReprintIntent = async (intentId: string) =>
  (
    await api.get<ApiResponse<PrintJob | null>>(
      `/api/v1/print-jobs/kitchen-reprints/${encodeURIComponent(intentId)}`,
    )
  ).data.data;
