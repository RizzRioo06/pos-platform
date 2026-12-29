import type { TrackedProduct } from "./productStockApi";
import type { ApiResponse } from "../types/api";
import { api } from "./client";

interface PurchaseLineInput {
  menuItemId: string;
  sku: string | null;
  unitCost: number;
  quantity: number;
}
export interface PurchaseLine extends Omit<PurchaseLineInput, "unitCost"> {
  id: string;
  itemName: string;
  unitCost: string;
  received: number;
  receipts: { reference: string; quantity: number; createdAt: string }[];
}
export interface Purchase {
  id: string;
  reference: string;
  supplierName: string;
  createdAt: string;
  status: "OPEN" | "PARTIAL" | "RECEIVED" | "CLOSED";
  total: string;
  lines: PurchaseLine[];
}
const path = "/api/v1/purchase-orders";
export const listPurchases = async (cursor?: string) =>
  (
    await api.get<ApiResponse<{ orders: Purchase[]; nextCursor: string | null }>>(path, {
      params: { cursor },
    })
  ).data.data;
export const createPurchase = async (
  supplierId: string,
  reference: string,
  lines: (PurchaseLineInput & {
    expected?: Pick<TrackedProduct, "stock" | "initialStock" | "updatedAt" | "onOrder">;
  })[],
) => (await api.post<ApiResponse<Purchase>>(path, { supplierId, reference, lines })).data.data;
export const closePurchase = async (order: Purchase) =>
  (
    await api.post<ApiResponse<Purchase>>(path + "/" + order.id + "/close", {
      expectedReceived: order.lines.reduce((sum, line) => sum + line.received, 0),
    })
  ).data.data;
export const receivePurchase = async (line: PurchaseLine, reference: string, quantity: number) =>
  (
    await api.post<ApiResponse<{ duplicate: boolean }>>(path + "/lines/" + line.id + "/receipts", {
      reference,
      quantity,
      expectedReceived: line.received,
    })
  ).data.data;
