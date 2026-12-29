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
  const response = await api.post<ApiResponse<PrintJob>>("/api/v1/print-jobs", payload, {
    timeout: 15000,
  });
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

/** Receipt amounts are in satang. Staff payment requests use baht. */
export interface ReceiptDocument {
  id: string;
  kind: "payment" | "stripe" | "retail" | "share" | "manual";
  refundable?: number;
  received?: number;
  method?: string;
  orderNumber: string;
  amount: number;
  recordedAt: string;
  reversed?: boolean;
  activeJobId: string | null;
  canClose: boolean;
  history: {
    id: string;
    status: PrintJobStatus;
    isReprint: boolean;
    createdAt: string;
    completedAt: string | null;
    attemptCount: number;
    printerId: string;
    errorCode: string | null;
    requesterId: string | null;
    closedBy: string | null;
  }[];
}
export interface ReceiptHistory {
  method: string;
  documents: ReceiptDocument[];
}

const receiptPath = (id: string) => "/api/v1/print-jobs/receipts/" + encodeURIComponent(id);
export async function getReceiptHistory(id: string) {
  return (await api.get<ApiResponse<ReceiptHistory>>(receiptPath(id), { timeout: 15000 })).data
    .data;
}

export async function requestReceipt(
  id: string,
  request: {
    documentId: string;
    previousJobId: string | null;
    paperSize: "58mm" | "80mm";
    receiptLanguage: "EN" | "MM";
    confirmed: true;
  },
) {
  return (
    await api.post<ApiResponse<Pick<PrintJob, "id" | "status">>>(receiptPath(id), request, {
      timeout: 15000,
    })
  ).data.data;
}

export async function closeStalledReceipt(id: string, jobId: string) {
  await api.post(
    receiptPath(id) + "/close-stalled",
    { jobId, printerChecked: true },
    { timeout: 15000 },
  );
}
