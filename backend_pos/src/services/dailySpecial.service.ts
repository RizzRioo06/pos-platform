import { DayOfWeek } from "@prisma/client";
import { prisma } from "../config/prisma";
import { emitMenuUpdated } from "../socket";
import { ApiError } from "../utils/errors";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

// Helper function to convert JavaScript getDay() to DayOfWeek enum
const getDayOfWeekEnum = (jsDay: number): DayOfWeek => {
  const dayMap: Record<number, DayOfWeek> = {
    0: "SUNDAY",
    1: "MONDAY",
    2: "TUESDAY",
    3: "WEDNESDAY",
    4: "THURSDAY",
    5: "FRIDAY",
    6: "SATURDAY",
  };

  const day = dayMap[jsDay];
  if (!day) {
    throw new ApiError(400, "Invalid day of week");
  }

  return day;
};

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

const DAILY_SPECIAL_CATEGORY_NAMES = new Set([
  "daily special",
  "daily specials",
  "special menu",
  "specials",
]);

const isDailySpecialCategory = (name?: string | null) =>
  DAILY_SPECIAL_CATEGORY_NAMES.has((name ?? "").trim().toLowerCase());

const invalidateCustomerMenuCache = async () => {
  await invalidateRestaurantMenuCaches();
};

// Helper function to validate menu item
const validateMenuItem = async (menuItemId: string): Promise<void> => {
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
    include: {
      category: true,
    },
  });

  if (!menuItem) {
    throw new ApiError(404, "Menu item not found");
  }

  if (!menuItem.isActive) {
    throw new ApiError(400, "Menu item is not active");
  }

  if (!menuItem.isAvailable) {
    throw new ApiError(400, "Menu item is not available");
  }

  if (!isDailySpecialCategory(menuItem.category?.nameEn)) {
    throw new ApiError(400, "Menu item must be from a daily special category");
  }
};

export const listDailySpecials = async () => {
  return prisma.dailySpecial.findMany({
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
  const today = new Date();
  const jsDay = today.getDay();
  const dayOfWeek = getDayOfWeekEnum(jsDay);

  return prisma.dailySpecial.findMany({
    where: { dayOfWeek },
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
    where: { dayOfWeek },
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
  await validateMenuItem(menuItemId);

  const existing = await prisma.dailySpecial.findFirst({
    where: {
      dayOfWeek,
      menuItemId,
    },
  });

  if (existing) {
    throw new ApiError(400, "This menu item is already assigned to this daily special day");
  }

  const created = await prisma.dailySpecial.create({
    data: { dayOfWeek, menuItemId },
    include: { menuItem: { include: { category: true } } },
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

  const existing = await prisma.dailySpecial.findFirst({
    where: {
      dayOfWeek,
      menuItemId,
    },
  });

  if (!existing) {
    throw new ApiError(404, "Daily special not found for this item and day");
  }

  const deleted = await prisma.dailySpecial.delete({ where: { id: existing.id } });
  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return deleted;
};
