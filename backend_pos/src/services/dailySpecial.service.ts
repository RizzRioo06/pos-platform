import { lockShopOrders } from "./orderLock";
import { scheduledCatalogItem } from "./catalogAvailability";
import type { DayOfWeek, Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { emitMenuUpdated } from "../socket";
import { ApiError } from "../utils/errors";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

import { shopWeekday } from "../utils/shopCalendar";

// Helper function to validate day of week
const validateDayOfWeek = (dayOfWeek: DayOfWeek): void => {
  const validDays: DayOfWeek[] = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ];
  if (!validDays.includes(dayOfWeek)) {
    throw new ApiError(400, "Invalid day of week");
  }
};

const invalidateCustomerMenuCache = async () => {
  await invalidateRestaurantMenuCaches();
};

// Helper function to validate menu item
const validateMenuItem = async (
  tx: Prisma.TransactionClient,
  menuItemId: string,
): Promise<void> => {
  const menuItem = await tx.menuItem.findUnique({
    where: { id: menuItemId },
    include: {
      category: true,
    },
  });

  if (!menuItem) {
    throw new ApiError(404, "Menu item not found");
  }

  if (!menuItem.isActive || !menuItem.category.isActive) {
    throw new ApiError(400, "Menu item is not active");
  }

  if (!menuItem.isAvailable) {
    throw new ApiError(400, "Menu item is not available");
  }

  if (!menuItem.category.scheduledOnly) {
    throw new ApiError(400, "Menu item must be from a daily special category");
  }
};

export const listDailySpecials = async () => {
  return prisma.dailySpecial.findMany({
    where: { menuItem: scheduledCatalogItem },
    include: {
      menuItem: {
        include: {
          category: true,
        },
      },
    },
    orderBy: [{ dayOfWeek: "asc" }, { createdAt: "asc" }],
  });
};

export const getTodaySpecials = async () => {
  const dayOfWeek = shopWeekday();

  return prisma.dailySpecial.findMany({
    where: { dayOfWeek, menuItem: scheduledCatalogItem },
    include: {
      menuItem: {
        include: {
          category: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });
};

export const getItemsByDay = async (dayOfWeek: DayOfWeek) => {
  validateDayOfWeek(dayOfWeek);

  return prisma.dailySpecial.findMany({
    where: { dayOfWeek, menuItem: scheduledCatalogItem },
    include: {
      menuItem: {
        include: {
          category: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });
};

export const addItemToDay = async (dayOfWeek: DayOfWeek, menuItemId: string) => {
  validateDayOfWeek(dayOfWeek);
  const created = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    await validateMenuItem(tx, menuItemId);

    const existing = await tx.dailySpecial.findFirst({
      where: {
        dayOfWeek,
        menuItemId,
      },
    });

    if (existing) {
      throw new ApiError(400, "This menu item is already assigned to this daily special day");
    }

    return tx.dailySpecial.create({
      data: { dayOfWeek, menuItemId },
      include: { menuItem: { include: { category: true } } },
    });
  });
  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return created;
};

export const removeItemFromDay = async (dayOfWeek: DayOfWeek, menuItemId: string) => {
  validateDayOfWeek(dayOfWeek);
  const deleted = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const existing = await tx.dailySpecial.findFirst({
      where: {
        dayOfWeek,
        menuItemId,
      },
    });

    if (!existing) {
      throw new ApiError(404, "Daily special not found for this item and day");
    }

    return tx.dailySpecial.delete({ where: { id: existing.id } });
  });
  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return deleted;
};
