import type {
  AdjustmentKind,
  AdjustmentLine,
  MovementKind,
  TrackedProduct,
} from "../../../api/productStockApi";
import { MAX_PRODUCT_UNITS, stockStatus } from "../catalog";

export const movementNames: Record<MovementKind, string> = {
  OPENING: "Opening stock",
  STOCK_ADJUSTED: "Manual adjustment",
  RESTOCKED: "Restocked",
  STOCK_RECEIVED: "Delivery",
  SALE: "Order placed",
  CANCELLATION: "Order cancelled",
  RETURN: "Return to stock",
  EXCHANGE: "Exchange issued",
  STAFF_USE: "Staff use",
  STAFF_REVERSAL: "Staff use reversed",
  COUNT: "Stocktake",
  DAMAGE: "Damage",
  LOSS: "Loss",
};

export function productStatus(item: TrackedProduct) {
  return stockStatus({
    hasStockTracking: true,
    stock: item.stock,
    initialStock: item.initialStock,
  });
}
export function suggestedUnits(item: TrackedProduct) {
  if (!item.initialStock) return null;
  return Math.max(0, item.initialStock - item.stock - item.onOrder);
}

export function findProducts<T extends TrackedProduct>(items: T[], query: string, filter: string) {
  const q = query.trim().toLowerCase();
  return items.filter(
    (item) =>
      (filter === "all" || productStatus(item) === filter) &&
      (!q ||
        [item.sku, item.barcode, item.nameEn, item.nameMy, item.nameTh, item.category.nameEn].some(
          (text) => text?.toLowerCase().includes(q),
        )),
  );
}

export interface CountDraft {
  item: TrackedProduct;
  value: string;
}
export function reviewStock(kind: AdjustmentKind, draft: CountDraft) {
  const { item, value } = draft;
  const quantity = Number(value);
  let issue = "";
  if (!/^\d+$/.test(value) || !Number.isInteger(quantity) || quantity > MAX_PRODUCT_UNITS)
    issue = "Enter a whole number from 0 to " + MAX_PRODUCT_UNITS.toLocaleString("en-US") + ".";
  else if (kind !== "COUNT") {
    if (quantity === 0) issue = "Enter at least one unit or clear the field.";
    else if (quantity > item.stock) issue = "Only " + item.stock + " units on hand.";
  }
  const after = kind === "COUNT" ? quantity : item.stock - quantity;
  const line: AdjustmentLine = {
    menuItemId: item.id,
    sku: item.sku,
    quantity,
    expectedStock: item.stock,
    expectedUpdatedAt: item.updatedAt,
  };
  return { valid: !issue, issue, after, delta: after - item.stock, line };
}

// Never silently rebase an existing physical count onto a newer stock snapshot.
export function reconcileCounts(drafts: CountDraft[], latest: TrackedProduct[]) {
  const index = new Map(latest.map((item) => [item.id, item]));
  return drafts.filter(({ item }) => {
    const current = index.get(item.id);
    return (
      current &&
      current.sku === item.sku &&
      current.updatedAt === item.updatedAt &&
      current.stock === item.stock
    );
  });
}
export const signedUnits = (value: number) => (value > 0 ? "+" + value : String(value));
