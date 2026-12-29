import { isAxiosError } from "axios";
import { api } from "./client";
import type { ApiResponse, ApiFailure } from "../types/api";
import type { Order } from "../types/domain";

const paymentTimeout = 30_000;

interface ConfirmPaymentPayload {
  paymentMethod: "CASH" | "PROMPTPAY";
  receivedAmount?: number;
  paymentNote?: string;
}

// Full order lines belong to review. Settlement returns a payment projection.
export interface PaymentInfo {
  id: string;
  orderNumber: string;
  tableId: string | null;
  grandTotal: number;
  paymentMethod: string | null;
  paymentStatus: string;
  paymentId: string | null;
  paidAt: string | null;
  status: string;
  receivedAmount: number | null;
  changeAmount: number | null;
  paymentNote: string | null;
}

type SplitPaymentRow = Omit<
  PaymentInfo,
  "status" | "receivedAmount" | "changeAmount" | "paymentNote" | "grandTotal"
> & {
  grandTotal: string | number;
};

export interface OrderGroupPaymentResult {
  orderIds: string[];
  paymentId: string;
  orders: (PaymentInfo | SplitPaymentRow)[];
  totalAmount: number;
  paymentMethod: "CASH" | "PROMPTPAY" | "SPLIT";
  paidAt: string;
  receivedAmount: number | null;
  changeAmount: number;
  paymentNote: string | null;
}

export interface StaffCheckoutRules {
  acceptCash: boolean;
  acceptPromptPay: boolean;
  printReceiptByDefault: boolean;
}

export interface OrderGroupPaymentReview {
  checkoutRules?: StaffCheckoutRules;
  split?: SplitBalance;
  discountVersion?: string;
  orders: Order[];
  totalAmount: number;
}

export const getOrderGroupPaymentReview = async (orderId: string, signal?: AbortSignal) => {
  const response = await api.get<ApiResponse<OrderGroupPaymentReview>>(
    `/api/v1/payments/${encodeURIComponent(orderId)}/review`,
    { signal, timeout: paymentTimeout },
  );
  return response.data.data;
};

export const paymentReviewIsStale = (error: unknown) => {
  if (!isAxiosError<ApiFailure>(error)) return false;
  return [
    "CHECKOUT_ACTIVE",
    "PAYMENT_GROUP_CHANGED",
    "PAYMENT_ALREADY_PROCESSED",
    "PAYMENT_ORDER_NOT_FOUND",
  ].includes(error.response?.data?.code ?? "");
};

export const confirmOrderGroupPayment = async (
  orderIds: string[],
  payload: ConfirmPaymentPayload & { expectedTotal?: number },
) => {
  const response = await api.patch<ApiResponse<OrderGroupPaymentResult>>(
    "/api/v1/payments/confirm",
    { orderIds, ...payload },
    { timeout: paymentTimeout },
  );
  return response.data.data;
};

export const confirmPayment = async (orderNumber: string, payload: ConfirmPaymentPayload) => {
  const response = await api.patch<ApiResponse<PaymentInfo>>(
    `/api/v1/payments/${encodeURIComponent(orderNumber)}/confirm`,
    payload,
  );
  return response.data.data;
};

export const getPayment = async (orderNumber: string, signal?: AbortSignal) => {
  const response = await api.get<ApiResponse<PaymentInfo>>(
    `/api/v1/payments/${encodeURIComponent(orderNumber)}`,
    { signal, timeout: paymentTimeout },
  );
  return response.data.data;
};

export type DiscountRule = { kind: "PERCENT" | "FIXED" | "UNIT_PRICE"; value: number };
export type DiscountRequest = {
  version: string;
  itemId: string | null;
  adjustment:
    | { kind: "CUSTOM"; reason: string; rule: DiscountRule }
    | { kind: "CLEAR"; reason: string }
    | { kind: "PROMOTION"; promotionId: string };
};
export type DiscountPreview = { before: number; after: number; discount: number };
type PromotionInput = { name: string; rule: DiscountRule; startsOn: string; endsOn: string };
export type Promotions = {
  today: string;
  offers: (Omit<PromotionInput, "rule"> & DiscountRule & { id: string })[];
};
const offersUrl = "/api/v1/payments/promotions";
export const listPromotions = async () =>
  (await api.get<ApiResponse<Promotions>>(offersUrl)).data.data;
export const savePromotion = async (offer: PromotionInput) =>
  (await api.post<ApiResponse<Promotions>>(offersUrl, offer)).data.data;
export const disablePromotion = async (id: string) =>
  (await api.patch<ApiResponse<Promotions>>(offersUrl + "/" + encodeURIComponent(id) + "/disable"))
    .data.data;
const discountUrl = (id: string) => "/api/v1/payments/" + encodeURIComponent(id) + "/discount";
export const previewDiscount = async (id: string, body: DiscountRequest) =>
  (await api.post<ApiResponse<DiscountPreview>>(discountUrl(id) + "/preview", body)).data.data;
export const applyDiscount = async (id: string, body: DiscountRequest) =>
  (await api.patch<ApiResponse<OrderGroupPaymentReview>>(discountUrl(id), body)).data.data;

export type ShareSelection =
  | { mode: "CUSTOM" }
  | { mode: "EQUAL"; people: number }
  | { mode: "ITEMS"; itemIds: string[] };
export type SplitBalance = {
  paid: number;
  remaining: number;
  tenders: Array<{
    id: string;
    mode: ShareSelection["mode"];
    method: "CASH" | "PROMPTPAY";
    amount: number;
    received: number;
    itemIds: string[];
    people: number | null;
    createdAt: string;
  }>;
};
export type ShareRequest = {
  version: string;
  previousId: string | null;
  amount: number;
  share: ShareSelection;
  tender: { method: "CASH"; received: number } | { method: "PROMPTPAY"; verified: true };
};
export type ShareResult =
  | { payment: OrderGroupPaymentResult }
  | { review: OrderGroupPaymentReview };
const splitUrl = (id: string) => "/api/v1/payments/" + encodeURIComponent(id) + "/split";
export const collectShare = async (id: string, input: ShareRequest) =>
  (
    await api.post<ApiResponse<ShareResult>>(
      splitUrl(id),
      {
        ...input,
        requestId: paymentRequestId(),
      },
      { timeout: paymentTimeout },
    )
  ).data.data;
export const returnShare = async (
  id: string,
  input: {
    action: "REFUND" | "VOID";
    amount: number;
    expectedRemaining: number;
    tenderId: string;
    reason: string;
    returned: true;
  },
) =>
  (
    await api.post<ApiResponse<{ review?: OrderGroupPaymentReview }>>(
      splitUrl(id) + "/return",
      {
        ...input,
        requestId: paymentRequestId(),
      },
      { timeout: paymentTimeout },
    )
  ).data.data;

// WebView on a local network may support getRandomValues without randomUUID.
function paymentRequestId() {
  const values = globalThis.crypto.getRandomValues(new Uint8Array(16));
  values[6] = (values[6]! & 15) | 64;
  values[8] = (values[8]! & 63) | 128;
  return Array.from(
    values,
    (v, n) => ([4, 6, 8, 10].includes(n) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
}
