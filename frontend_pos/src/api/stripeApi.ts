import { api } from "./client";
import { deployment } from "../config/runtime";
import type { ApiResponse } from "../types/api";

export type PaymentView = {
  amount: number;
  discount?: number;
  split?: boolean;
  orderTotal?: number;
  currency: string;
  status: string;
  active: boolean;
  payable: boolean;
  eligible: boolean;
  enabled: boolean;
  method: string | null;
  paidOnline: boolean;
  refundFailed: boolean;
  attemptId: string | null;
  refunded: number;
  refundable: number;
  refundPending: boolean;
  attempts?: {
    id: string;
    sessionId: string | null;
    intentId: string | null;
    chargeId: string | null;
    status: string;
    method: string | null;
    failureCode: string | null;
    amount: number;
    createdAt: string;
    refunds: {
      id: string;
      refundId: string | null;
      amount: number;
      status: string;
      createdAt: string;
    }[];
  }[];
};

const storageId = (id: string) => "pos." + deployment.id + ".stripe.order." + id;
export function rememberCheckout(id: string, key: string) {
  try {
    window.sessionStorage.setItem(storageId(id), key);
  } catch {
    /* Keep the successful order and staff payment option. */
  }
}
export function checkoutKey(id: string) {
  try {
    return window.sessionStorage.getItem(storageId(id));
  } catch {
    return null;
  }
}
export function stripeApi(id: string, admin = false) {
  const base = "/api/v1/stripe/" + (admin ? "admin/" : "orders/") + id;
  const options = {
    timeout: 35000,
    headers: admin ? {} : { "X-Order-Key": checkoutKey(id) ?? "" },
  };
  const post = async <T>(path: string, body: unknown) =>
    (await api.post<ApiResponse<T>>(base + path, body, options)).data.data;
  return {
    read: async () => (await api.get<ApiResponse<PaymentView>>(base, options)).data.data,
    sync: (attemptId: string, cancel: boolean) => post<PaymentView>("/sync", { attemptId, cancel }),
    check: (attemptId: string) => post<PaymentView>("/check", { attemptId }),
    start: (expectedAmount: number) =>
      post<{ url: string | null }>("/checkout", { expectedAmount }),
    refund: (requestId: string, amount: number, expectedRemaining: number) =>
      post<PaymentView>("/refunds", { requestId, amount, expectedRemaining }),
  };
}
export function paymentLabel(state: Pick<PaymentView, "status" | "refundPending">) {
  const labels: Record<string, string> = {
    CREATING: "Preparing checkout",
    OPEN: "Checkout open",
    PENDING: "Payment processing",
    FAILED: "Payment unsuccessful",
    EXPIRED: "Checkout expired",
    CANCELLED: "Checkout cancelled",
    PAID: "Paid",
    UNPAID: "Unpaid",
    PARTIALLY_REFUNDED: "Partially refunded",
    REFUNDED: "Refunded",
  };
  return (labels[state.status] ?? state.status) + (state.refundPending ? " · Refund pending" : "");
}

export type StripeReviewQuery = {
  filter: "unresolved" | "refunds" | "all";
  page: number;
  search: string;
};

export type StripeReviewRow = Pick<
  PaymentView,
  "amount" | "status" | "active" | "method" | "refunded" | "refundPending" | "refundFailed"
> & {
  orderId: string;
  orderNumber: string;
  attemptId: string;
  createdAt: string;
  staffPaid: boolean;
  canCheck: boolean;
};

export type StripeReviewPage = { rows: StripeReviewRow[]; hasMore: boolean };

export async function listStripeReviews(params: StripeReviewQuery) {
  const response = await api.get<ApiResponse<StripeReviewPage>>("/api/v1/stripe/admin/review", {
    params,
    timeout: 15000,
  });
  return response.data.data;
}
