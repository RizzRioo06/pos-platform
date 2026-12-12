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

const normalizeDate = (value: unknown, fieldName: string): Date => {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, `${fieldName} is invalid`);
  }
  return date;
};

const normalizeDateRange = (start?: unknown, end?: unknown) => {
  if (start === undefined && end === undefined) {
    return undefined;
  }
  if (start === undefined || end === undefined) {
    throw new ApiError(400, "start and end are required together");
  }

  const startDate = normalizeDate(start, "start");
  const endDate = normalizeDate(end, "end");

  const rangeStart = new Date(startDate);
  rangeStart.setHours(0, 0, 0, 0);
  const rangeEnd = new Date(endDate);
  rangeEnd.setHours(23, 59, 59, 999);

  if (rangeStart > rangeEnd) {
    throw new ApiError(400, "start must be before or equal to end");
  }

  return { gte: rangeStart, lte: rangeEnd };
};

const parseQuantity = (value: unknown): number => {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new ApiError(400, "Quantity must be at least 1");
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

export const getDishAdjustments = async (params?: { start?: unknown; end?: unknown }) => {
  const range = normalizeDateRange(params?.start, params?.end);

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
  const today = new Date();
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setHours(23, 59, 59, 999);

  const records = await prisma.dishAdjustment.findMany({
    where: {
      reason: DishAdjustmentReason.STAFF_CONSUMPTION,
      createdAt: { gte: start, lte: end },
    },
    include: dishAdjustmentInclude,
    orderBy: { createdAt: "desc" },
  });

  return records.map(mapRecord);
};

export const createDishAdjustment = async (payload: { menuItemId?: unknown; quantity?: unknown }) => {
  const menuItemId = parseMenuItemId(payload.menuItemId);
  const quantity = parseQuantity(payload.quantity);

  const created = await prisma.$transaction(async (tx) => {
    const menuItem = await tx.menuItem.findUnique({
      where: { id: menuItemId },
      select: {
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
        },
      });

      if (stockUpdate.count !== 1) {
        throw new ApiError(400, `Insufficient stock. Only ${currentStock} item(s) remaining.`);
      }
    }

    const adjustment = await tx.dishAdjustment.create({
      data: {
        menuItemId,
        quantity,
        reason: DishAdjustmentReason.STAFF_CONSUMPTION,
      },
      include: dishAdjustmentInclude,
    });

    return adjustment;
  });

  return mapRecord(created);
};

export const deleteDishAdjustment = async (id: string) => {
  const adjustmentId = typeof id === "string" ? id.trim() : "";
  if (!adjustmentId) {
    throw new ApiError(400, "Dish adjustment id is required");
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.dishAdjustment.findUnique({
      where: { id: adjustmentId },
      include: dishAdjustmentInclude,
    });

    if (!existing || existing.reason !== DishAdjustmentReason.STAFF_CONSUMPTION) {
      throw new ApiError(404, "Dish adjustment not found");
    }

    if (existing.menuItem.hasStockTracking) {
      await tx.menuItem.update({
        where: { id: existing.menuItemId },
        data: {
          stock: {
            increment: existing.quantity,
          },
        },
      });
    }

    await tx.dishAdjustment.delete({
      where: { id: adjustmentId },
    });

    return existing;
  });

  return mapRecord(deleted);
};
