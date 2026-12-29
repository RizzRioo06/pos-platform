import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface TrackedProduct {
  id: string;
  sku: string | null;
  barcode: string | null;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  category: { nameEn: string };
  stock: number;
  initialStock: number | null;
  onOrder: number;
  isAvailable: boolean;
  updatedAt: string;
}

export interface AdjustmentLine {
  menuItemId: string;
  sku: string | null;
  quantity: number;
  expectedStock: number;
  expectedUpdatedAt: string;
}
export type AdjustmentKind = "COUNT" | "DAMAGE" | "LOSS";
export type MovementKind =
  | AdjustmentKind
  | "OPENING"
  | "STOCK_ADJUSTED"
  | "RESTOCKED"
  | "STOCK_RECEIVED"
  | "SALE"
  | "CANCELLATION"
  | "RETURN"
  | "EXCHANGE"
  | "STAFF_USE"
  | "STAFF_REVERSAL";
export interface Movement {
  id: number;
  menuItemId: string;
  sku: string | null;
  itemName: string;
  before: number | null;
  after: number | null;
  reference: string | null;
  createdAt: string;
  kind: MovementKind;
  actor: string;
}
const root = "/api/v1/product-stock";
export const listTrackedProducts = async () =>
  (await api.get<ApiResponse<TrackedProduct[]>>(root)).data.data;
export const applyAdjustment = async (
  kind: AdjustmentKind,
  reference: string,
  lines: AdjustmentLine[],
) =>
  (
    await api.post<ApiResponse<{ duplicate: boolean; count: number }>>(root + "/adjustments", {
      kind,
      reference,
      lines,
    })
  ).data.data;
export const listMovements = async (filters: {
  itemId?: string;
  kind?: MovementKind;
  q?: string;
  beforeId?: number;
}) =>
  (
    await api.get<ApiResponse<{ rows: Movement[]; next: number | null }>>(root + "/movements", {
      params: filters,
    })
  ).data.data;

export interface PlanningProduct extends TrackedProduct {
  sendToKitchen: boolean;
  unitsSold: number;
  slowMoving: boolean;
  forecast: {
    status: "ready" | "stockout" | "paused" | "insufficient" | "no_sales";
    daysLeft: number | null;
    leadDays: number | null;
    observationDays: number;
  };
  stockValue: string | null;
  unitCost: string | null;
  receivedAt: string | null;
  supplierId: string | null;
  supplierName: string | null;
}

export interface SupplierPerformance {
  id: string;
  name: string;
  isActive: boolean;
  currentOrders: number;
  previousOrders: number;
  currentUnits: number;
  previousUnits: number;
  currentValue: string;
  previousValue: string;
  receivedUnits: number;
  openUnits: number;
  closedShortUnits: number;
  completedOrders: number;
  timedOrders: number;
  averageDays: number | null;
}

export interface StockPlan {
  purchasing: {
    previousStart: string;
    previousEnd: string;
    suppliers: SupplierPerformance[];
  };
  start: string;
  end: string;
  timeZone: string;
  products: PlanningProduct[];
}

export const getStockPlan = async () =>
  (await api.get<ApiResponse<StockPlan>>(root + "/replenishment")).data.data;
