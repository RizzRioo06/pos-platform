import { captureCosts } from "./costSnapshot.service";
import { dateRange, shopDateLabel } from "../utils/shopCalendar";
import { shopDayBounds } from "./shopDayBounds";
import { syncDailyMenuAvailability } from "./dailyMenu.service";
import { recordMovement } from "./stockMovement";
import { notifyStockChange } from "./productStock.service";
import { lockShopOrders } from "./orderLock";
import { DishAdjustmentReason, Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";

type DishAdjustmentRecord = {
  id: string;
  menuItemId: string;
  quantity: number;
  reason: DishAdjustmentReason;
  createdAt: string;
  menuItem: {
    id: string;
    nameEn: string;
    nameMy: string;
    nameTh: string;
    price: number;
    hasStockTracking: boolean;
    stock: number | null;
  };
};

const parseQuantity = (value: unknown): number => {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647) {
    throw new ApiError(400, "Quantity must be a whole number between 1 and 2147483647");
  }
  return quantity;
};

const parseMenuItemId = (value: unknown): string => {
  const menuItemId = typeof value === "string" ? value.trim() : "";
  if (!menuItemId) {
    throw new ApiError(400, "Menu item is required");
  }
  return menuItemId;
};

const mapRecord = (record: {
  id: string;
  menuItemId: string;
  quantity: number;
  reason: DishAdjustmentReason;
  createdAt: Date;
  menuItem: {
    id: string;
    nameEn: string;
    nameMy: string;
    nameTh: string;
    price: Prisma.Decimal;
    hasStockTracking: boolean;
    stock: number | null;
  };
}): DishAdjustmentRecord => ({
  id: record.id,
  menuItemId: record.menuItemId,
  quantity: record.quantity,
  reason: record.reason,
  createdAt: record.createdAt.toISOString(),
  menuItem: {
    id: record.menuItem.id,
    nameEn: record.menuItem.nameEn,
    nameMy: record.menuItem.nameMy,
    nameTh: record.menuItem.nameTh,
    price: Number(record.menuItem.price),
    hasStockTracking: record.menuItem.hasStockTracking,
    stock: record.menuItem.stock,
  },
});

const dishAdjustmentInclude = {
  menuItem: {
    select: {
      id: true,
      nameEn: true,
      nameMy: true,
      nameTh: true,
      price: true,
      hasStockTracking: true,
      stock: true,
    },
  },
} as const;

export const getDishAdjustments = async (params?: { start?: string; end?: string }) => {
  const range =
    params?.start === undefined && params?.end === undefined
      ? undefined
      : await shopDayBounds(dateRange(params.start, params.end));

  const records = await prisma.dishAdjustment.findMany({
    where: {
      reason: DishAdjustmentReason.STAFF_CONSUMPTION,
      ...(range ? { createdAt: range } : {}),
    },
    include: dishAdjustmentInclude,
    orderBy: { createdAt: "desc" },
  });

  return records.map(mapRecord);
};

export const getTodayDishAdjustments = async () => {
  const today = shopDateLabel(new Date());
  return getDishAdjustments({ start: today, end: today });
};

export const createDishAdjustment = async (
  payload: { menuItemId?: unknown; quantity?: unknown },
  actorId?: string,
) => {
  const menuItemId = parseMenuItemId(payload.menuItemId);
  const quantity = parseQuantity(payload.quantity);

  const created = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const menuItem = await tx.menuItem.findUnique({
      where: { id: menuItemId },
      select: {
        sku: true,
        sendToKitchen: true,
        isDailyItem: true,
        id: true,
        nameEn: true,
        nameMy: true,
        nameTh: true,
        price: true,
        hasStockTracking: true,
        stock: true,
      },
    });

    if (!menuItem) {
      throw new ApiError(404, "Menu item not found");
    }

    if (menuItem.hasStockTracking) {
      const currentStock = menuItem.stock ?? 0;
      if (currentStock < quantity) {
        throw new ApiError(400, `Insufficient stock. Only ${currentStock} item(s) remaining.`);
      }

      const stockUpdate = await tx.menuItem.updateMany({
        where: {
          id: menuItemId,
          hasStockTracking: true,
          stock: { gte: quantity },
        },
        data: {
          stock: { decrement: quantity },
          ...(currentStock === quantity ? { isAvailable: false } : {}),
        },
      });

      if (stockUpdate.count !== 1) {
        throw new ApiError(400, `Insufficient stock. Only ${currentStock} item(s) remaining.`);
      }
      if (quantity === currentStock) await syncDailyMenuAvailability(tx, menuItem, false);
    }

    const adjustment = await tx.dishAdjustment.create({
      data: {
        menuItemId,
        quantity,
        trackedAtUse: menuItem.hasStockTracking,
        reason: DishAdjustmentReason.STAFF_CONSUMPTION,
      },
      include: dishAdjustmentInclude,
    });

    if (menuItem.hasStockTracking && menuItem.stock !== null)
      await recordMovement(tx, menuItem, {
        kind: "STAFF_USE",
        before: menuItem.stock,
        after: menuItem.stock - quantity,
        reference: adjustment.id,
        actorId,
      });
    await captureCosts(tx, [
      {
        source: { adjustmentId: adjustment.id },
        menuItemId,
        quantity,
        kitchen: menuItem.sendToKitchen,
      },
    ]);
    return adjustment;
  });

  if (created.menuItem.hasStockTracking) await notifyStockChange();
  return mapRecord(created);
};

export const deleteDishAdjustment = async (id: string, actorId?: string) => {
  const adjustmentId = typeof id === "string" ? id.trim() : "";
  if (!adjustmentId) {
    throw new ApiError(400, "Dish adjustment id is required");
  }

  const deleted = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const existing = await tx.dishAdjustment.findUnique({
      where: { id: adjustmentId },
      include: dishAdjustmentInclude,
    });

    if (!existing || existing.reason !== DishAdjustmentReason.STAFF_CONSUMPTION) {
      throw new ApiError(404, "Dish adjustment not found");
    }

    if (
      existing.trackedAtUse !== false &&
      existing.menuItem.hasStockTracking &&
      existing.menuItem.stock !== null
    ) {
      if (existing.menuItem.stock > 2147483647 - existing.quantity)
        throw new ApiError(409, "Not enough stock capacity to undo this adjustment.");
      const restored = await tx.menuItem.update({
        where: { id: existing.menuItemId },
        data: {
          ...(existing.menuItem.stock === 0 ? { isAvailable: true } : {}),
          stock: {
            increment: existing.quantity,
          },
        },
      });
      if (existing.menuItem.stock === 0) await syncDailyMenuAvailability(tx, restored, true);
      await recordMovement(tx, restored, {
        kind: "STAFF_REVERSAL",
        before: existing.menuItem.stock,
        after: restored.stock,
        reference: existing.id,
        actorId,
      });
    }

    await tx.dishAdjustment.delete({
      where: { id: adjustmentId },
    });

    return existing;
  });

  if (deleted.menuItem.hasStockTracking) await notifyStockChange();
  return mapRecord(deleted);
};
