import type { Prisma, MenuItem } from "@prisma/client";
import { ApiError } from "../utils/errors";
import { syncDailyMenuAvailability } from "./dailyMenu.service";
import { recordMovement } from "./stockMovement";

type StockConflictAction = "REDUCE_QUANTITY" | "REMOVE_ITEM";

export interface StockConflict {
  menuItemId: string;
  name: string;
  requestedQuantity: number;
  availableQuantity: number;
  action: StockConflictAction;
}

export function createStockConflict(
  menuItem: {
    id: string;
    nameEn: string;
    isAvailable?: boolean;
    stock: number | null;
  },
  requestedQuantity: number,
): StockConflict | null {
  const availableQuantity = menuItem.isAvailable === false ? 0 : Math.max(0, menuItem.stock ?? 0);

  if (availableQuantity >= requestedQuantity) {
    return null;
  }

  return {
    menuItemId: menuItem.id,
    name: menuItem.nameEn,
    requestedQuantity,
    availableQuantity,
    action: availableQuantity > 0 ? "REDUCE_QUANTITY" : "REMOVE_ITEM",
  };
}

export function throwStockConflicts(stockConflicts: StockConflict[]): never {
  throw new ApiError(409, "Some cart items need to be updated before checkout.", [], {
    code: "STOCK_CONFLICT",
    details: { stockConflicts },
  });
}

type StockRow = Pick<MenuItem, "id" | "nameEn" | "stock" | "isAvailable">;

// Use the catalog snapshot already loaded under the shop lock, after checking
// that all requested products exist and their tracking settings still match.
export function assertTrackedStockAvailable(
  latest: ReadonlyMap<string, StockRow>,
  requests: ReadonlyMap<string, number>,
) {
  const conflicts: StockConflict[] = [];
  for (const [id, quantity] of requests) {
    const item = latest.get(id);
    if (!item)
      throw new ApiError(409, "Catalog changed. Reload the item before ordering.", [], {
        code: "CATALOG_CHANGED",
      });
    const conflict = createStockConflict(item, quantity);
    if (conflict) conflicts.push(conflict);
  }
  if (conflicts.length) throwStockConflicts(conflicts);
}

export async function decrementSoldStock(
  tx: Prisma.TransactionClient,
  id: string,
  quantity: number,
  reference: string,
  actorId?: string,
) {
  // Return each new balance from the guarded decrement itself. Repeated
  // lines for the same SKU must still write separate, contiguous movements.
  const [item] = await tx.menuItem.updateManyAndReturn({
    where: { id, hasStockTracking: true, isAvailable: true, stock: { gte: quantity } },
    data: { stock: { decrement: quantity } },
    select: { id: true, stock: true, nameEn: true, sku: true, isDailyItem: true },
  });
  if (!item) {
    const latest = await tx.menuItem.findUnique({
      where: { id },
      select: { id: true, nameEn: true, stock: true, isAvailable: true },
    });
    const conflict = createStockConflict(latest ?? { id, nameEn: "Item", stock: 0 }, quantity);
    if (conflict) throwStockConflicts([conflict]);
  }
  if (!item || item.stock === null)
    throw new ApiError(409, "Stock tracking changed while selling.");
  if (item.stock === 0) {
    await tx.menuItem.update({ where: { id }, data: { isAvailable: false } });
    await syncDailyMenuAvailability(tx, item, false);
  }
  await recordMovement(tx, item, {
    before: item.stock + quantity,
    after: item.stock,
    kind: "SALE",
    reference,
    actorId,
  });
}

export async function restoreTrackedStock(
  tx: Prisma.TransactionClient,
  items: { menuItemId: string | null; quantity: number; trackedAtSale?: boolean | null }[],
  reference: string,
  actorId?: string,
) {
  const quantityByMenuItem = new Map<string, number>();
  for (const item of items) {
    if (!item.menuItemId || item.trackedAtSale === false) {
      continue;
    }
    quantityByMenuItem.set(
      item.menuItemId,
      (quantityByMenuItem.get(item.menuItemId) ?? 0) + item.quantity,
    );
  }

  for (const [menuItemId, quantity] of quantityByMenuItem.entries()) {
    const item = await tx.menuItem.findUnique({ where: { id: menuItemId } });
    if (!item?.hasStockTracking || item.stock === null) continue;
    if (item.stock > 2147483647 - quantity)
      throw new ApiError(409, "Not enough stock capacity to restore cancelled items.");
    const restored = await tx.menuItem.update({
      where: { id: menuItemId },
      data: { stock: { increment: quantity }, ...(item.stock === 0 ? { isAvailable: true } : {}) },
    });
    if (item.stock === 0) await syncDailyMenuAvailability(tx, item, true);
    await recordMovement(tx, item, {
      before: item.stock,
      after: restored.stock,
      kind: "CANCELLATION",
      reference,
      actorId,
    });
  }
}
