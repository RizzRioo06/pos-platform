import { api } from "./client";
import type { ApiResponse } from "../types/api";

export type ManualKind = "CASH_IN" | "CASH_OUT" | "CASH_REFUND";
interface ShiftSummary {
  id: string;
  revision: number;
  openedAt: string;
  openedBy: string;
  openingFloat: number;
  closedAt: string | null;
  closedBy: string | null;
  expectedCash: number;
  countedCash: number | null;
  variance: number | null;
}

export interface DrawerView {
  timeZone: string;
  activeId: string | null;
  shift:
    | (ShiftSummary & {
        cashSales: number;
        promptPay: number;
        cashIn: number;
        cashOut: number;
        cashRefunds: number;
      })
    | null;
  movements: {
    id: string;
    position: number;
    actor: string;
    amount: number;
    kind: ManualKind | "CASH" | "PROMPTPAY";
    reason: string | null;
    paymentId: string | null;
    createdAt: string;
  }[];
  nextBefore: number | null;
  history: ShiftSummary[];
  nextHistory: string | null;
}

export type DrawerAction =
  | { type: "open"; openingFloat: number; requestId: string }
  | {
      type: "movement";
      id: string;
      revision: number;
      amount: number;
      kind: ManualKind;
      reason: string;
      requestId: string;
    }
  | { type: "close"; id: string; revision: number; countedCash: number };

export interface DrawerQuery {
  shiftId?: string;
  before?: number;
  historyCursor?: string;
}

const path = "/api/v1/cash-shifts";
const timeout = 15_000;
export async function getDrawer(params: DrawerQuery, signal: AbortSignal) {
  const result = await api.get<ApiResponse<DrawerView>>(path, { params, signal, timeout });
  return result.data.data;
}

export async function saveDrawer(action: DrawerAction) {
  if (action.type === "open") {
    const { requestId, openingFloat } = action;
    return api.post(path, { requestId, openingFloat }, { timeout });
  }
  const { type, id, ...body } = action;
  return api.post(path + "/" + id + (type === "movement" ? "/movements" : "/close"), body, {
    timeout,
  });
}
