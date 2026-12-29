import type { PlanningProduct } from "../../../api/productStockApi";
import { productStatus, suggestedUnits } from "./productStock";
import { MAX_PRODUCT_UNITS } from "../catalog";

export const coverageOptions = [7, 14, 30] as const;
export type Coverage = (typeof coverageOptions)[number];
export const purchaseLineLimit = 100;

export function lowStock(item: PlanningProduct) {
  const status = productStatus(item);
  return status === "low" || status === "empty";
}

export function reorderUnits(item: PlanningProduct) {
  return lowStock(item) ? (suggestedUnits(item) ?? 0) : 0;
}

export function hasDemand(item: PlanningProduct) {
  return item.forecast?.status === "ready" || item.forecast?.status === "stockout";
}

export function forecastUnits(item: PlanningProduct, coverage: Coverage) {
  if (!hasDemand(item)) return 0;
  const { observationDays, leadDays } = item.forecast;
  // Round only the final demand in units. Incoming stock reduces the order
  // quantity but has no promised arrival date and cannot extend days on hand.
  const demand = Math.ceil((item.unitsSold * (coverage + (leadDays ?? 0))) / observationDays);
  return Math.max(0, demand - item.stock - item.onOrder);
}

export function plannedUnits(item: PlanningProduct, coverage: Coverage | null) {
  return coverage === null ? reorderUnits(item) : forecastUnits(item, coverage);
}

export function atRisk(item: PlanningProduct) {
  const { daysLeft, leadDays } = item.forecast;
  return hasDemand(item) && daysLeft !== null && leadDays !== null && daysLeft <= leadDays;
}

export function demandFilters(coverage: Coverage) {
  return {
    "All products": () => true,
    "Order suggested": (p: PlanningProduct) => forecastUnits(p, coverage) > 0,
    "May run out before delivery": atRisk,
    "No estimate": (p: PlanningProduct) => !hasDemand(p),
  };
}

export const planFilters = {
  "Low or sold out": lowStock,
  Reorder: (item: PlanningProduct) => reorderUnits(item) > 0,
  "Covered by deliveries": (item: PlanningProduct) =>
    lowStock(item) && item.stock < (item.initialStock ?? 0) && suggestedUnits(item) === 0,
  "No target": (item: PlanningProduct) => !item.initialStock,
  "Slow moving": (item: PlanningProduct) => item.slowMoving,
  "Missing cost": (item: PlanningProduct) => item.stockValue === null,
  "All products": () => true,
};

export function valuation(products: PlanningProduct[]) {
  let cents = 0,
    missing = 0,
    units = 0;
  for (const item of products) {
    units += item.stock;
    if (item.stockValue === null) missing += item.stock;
    else cents += Math.round(Number(item.stockValue) * 100);
  }
  return { units, missing, known: cents / 100 };
}

// Only IDs and the optional coverage period travel between views. Review against
// fresh stock before offering an editable supplier order.
export function buildReorder(
  products: PlanningProduct[],
  selection: string,
  coverageParam: string | null = null,
) {
  const coverage = coverageOptions.find((days) => String(days) === coverageParam) ?? null;
  if (coverageParam !== null && coverage === null) return null;
  const ids = selection.split(",");
  if (ids.length > purchaseLineLimit || new Set(ids).size !== ids.length) return null;
  const index = new Map(products.map((item) => [item.id, item]));
  const lines = [];
  let supplierId: string | null | undefined;
  for (const id of ids) {
    const item = index.get(id);
    if (!item) return null;
    const units = plannedUnits(item, coverage);
    if (!Number.isSafeInteger(units) || units <= 0 || units > MAX_PRODUCT_UNITS) return null;
    if (supplierId !== undefined && item.supplierId !== supplierId) return null;
    supplierId = item.supplierId;
    lines.push({ item, quantity: String(units), cost: item.unitCost ?? "" });
  }
  return { supplierId: supplierId ?? "", lines };
}
