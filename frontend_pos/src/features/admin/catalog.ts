import type { MenuItem } from "../../types/domain";

// PostgreSQL INTEGER limit shared by item entry, purchase orders and stock counts.
export const MAX_PRODUCT_UNITS = 2_147_483_647;

export const catalogDraft = (item?: MenuItem) => ({
  sku: item?.sku ?? "",
  barcode: item?.barcode ?? "",
  productCode: item?.productCode ?? "",
  variantSize: item?.variantSize ?? "",
  variantColor: item?.variantColor ?? "",
  sendToKitchen: item?.sendToKitchen ?? true,
});

export const productInputs = [
  ["sku", "SKU", 64],
  ["barcode", "Barcode", 80],
  ["productCode", "Product code", 64],
  ["variantColor", "Color", 40],
  ["variantSize", "Size", 40],
] as const;

type Stock = Pick<MenuItem, "hasStockTracking" | "stock" | "initialStock">;
export function stockChanges(draft: Stock, existing: Stock | null) {
  const tracking = Boolean(draft.hasStockTracking);
  const changed =
    !existing ||
    tracking !== !!existing.hasStockTracking ||
    (tracking && draft.stock !== existing.stock);
  return {
    ...(changed
      ? {
          hasStockTracking: tracking,
          ...(tracking ? { stock: draft.stock } : {}),
          ...(existing ? { expectedStock: existing.stock ?? null } : {}),
        }
      : {}),
    ...(tracking && draft.initialStock !== existing?.initialStock
      ? { initialStock: draft.initialStock }
      : {}),
  };
}

export function stockStatus(item: Stock) {
  if (!item.hasStockTracking) return "untracked";
  const current = Number(item.stock ?? 0);
  if (current <= 0) return "empty";
  const target = Number(item.initialStock ?? 0);
  return current <= (target > 0 ? Math.max(1, Math.ceil(target * 0.2)) : 5) ? "low" : "available";
}
