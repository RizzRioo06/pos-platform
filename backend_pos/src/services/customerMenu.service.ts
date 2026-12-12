import { DayOfWeek } from "@prisma/client";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import {
  getCachedCustomerMenu,
  getCustomerMenuCacheKey,
  setCachedCustomerMenu,
} from "./customerMenuCache.service";

const SPECIAL_MENU_CATEGORY_NAMES = new Set([
  "daily special",
  "daily specials",
  "special menu",
  "specials",
]);

const inflightMenuLoads = new Map<string, Promise<CustomerMenuPayload>>();

const isSpecialMenuCategory = (name?: string | null) =>
  SPECIAL_MENU_CATEGORY_NAMES.has((name ?? "").trim().toLowerCase());

const getDayOfWeekEnum = (date = new Date()): DayOfWeek => {
  const day = date.getDay();
  if (day === 0) return "SUNDAY";
  if (day === 1) return "MONDAY";
  if (day === 2) return "TUESDAY";
  if (day === 3) return "WEDNESDAY";
  if (day === 4) return "THURSDAY";
  if (day === 5) return "FRIDAY";
  return "SATURDAY";
};

const timed = async <T>(
  name: string,
  queryTimings: Array<{ name: string; durationMs: number }>,
  fn: () => Promise<T>,
) => {
  const started = performance.now();
  try {
    return await fn();
  } finally {
    queryTimings.push({
      name,
      durationMs: Number((performance.now() - started).toFixed(2)),
    });
  }
};

const toNumber = (value: unknown) => Number(value ?? 0);

export interface CustomerMenuPayload {
  categories: Array<{
    id: string;
    nameEn: string;
    nameMy: string;
    nameTh: string;
  }>;
  items: Array<{
    id: string;
    categoryId: string;
    nameEn: string;
    nameMy: string;
    nameTh: string;
    descriptionEn: string | null;
    descriptionMy: string | null;
    descriptionTh: string | null;
    price: number;
    boxFeeEnabled: boolean;
    boxFee: number;
    imageUrl: string | null;
    isAvailable: boolean;
    isActive: boolean;
    hasActiveAddOns: boolean;
    hasActiveModifiers: boolean;
    hasStockTracking: boolean;
    stock: number | null;
  }>;
  dailySpecialIds: string[];
}

const buildCustomerMenuFromDatabase = async (
  queryTimings: Array<{ name: string; durationMs: number }>,
): Promise<CustomerMenuPayload> => {
  const dayOfWeek = getDayOfWeekEnum();
  const [categories, items, dailySpecials, activeAddOnAssignments, activeModifierAssignments] =
    await Promise.all([
    timed("category.findMany", queryTimings, () =>
      prisma.category.findMany({
        where: { isActive: true },
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          nameEn: true,
          nameMy: true,
          nameTh: true,
        },
      }),
    ),
    timed("menuItem.findMany.customerMenu", queryTimings, () =>
      prisma.menuItem.findMany({
        where: { isActive: true },
        orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
        select: {
          id: true,
          categoryId: true,
          nameEn: true,
          nameMy: true,
          nameTh: true,
          descriptionEn: true,
          descriptionMy: true,
          descriptionTh: true,
          price: true,
          boxFeeEnabled: true,
          boxFee: true,
          imageUrl: true,
          isAvailable: true,
          isActive: true,
          hasStockTracking: true,
          stock: true,
        },
      }),
    ),
    timed("dailySpecial.findMany.today", queryTimings, () =>
      prisma.dailySpecial.findMany({
        where: { dayOfWeek },
        select: { menuItemId: true },
        orderBy: { createdAt: "asc" },
      }),
    ),
    timed("menuItemAddOn.findMany.customerMenuActive", queryTimings, () =>
      prisma.menuItemAddOn.findMany({
        where: {
          addOn: { isActive: true },
        },
        select: {
          menuItemId: true,
        },
        distinct: ["menuItemId"],
      }),
    ),
    timed("menuItemModifierGroup.findMany.customerMenuActive", queryTimings, () =>
      prisma.menuItemModifierGroup.findMany({
        where: {
          modifierGroup: {
            isActive: true,
            options: { some: { isActive: true } },
          },
        },
        select: {
          menuItemId: true,
        },
        distinct: ["menuItemId"],
      }),
    ),
  ]);

  const visibleCategories = categories.filter((category) => !isSpecialMenuCategory(category.nameEn));
  const specialCategoryIds = new Set(
    categories
      .filter((category) => isSpecialMenuCategory(category.nameEn))
      .map((category) => category.id),
  );
  const activeAddOnItemIds = new Set(activeAddOnAssignments.map((assignment) => assignment.menuItemId));
  const activeModifierItemIds = new Set(
    activeModifierAssignments.map((assignment) => assignment.menuItemId),
  );
  const dailySpecialIds = new Set(dailySpecials.map((special) => special.menuItemId));
  const visibleItems = items.filter(
    (item) => !specialCategoryIds.has(item.categoryId) || dailySpecialIds.has(item.id),
  );

  return {
    categories: visibleCategories,
    items: visibleItems.map((item) => ({
      ...item,
      price: toNumber(item.price),
      boxFee: toNumber(item.boxFee),
      hasActiveAddOns: activeAddOnItemIds.has(item.id),
      hasActiveModifiers: activeModifierItemIds.has(item.id),
    })),
    dailySpecialIds: [...dailySpecialIds],
  };
};

export const getCustomerMenu = async () => {
  const dayOfWeek = getDayOfWeekEnum();
  const cacheKey = getCustomerMenuCacheKey(undefined, undefined, dayOfWeek);
  const queryTimings: Array<{ name: string; durationMs: number }> = [];

  const cached = await getCachedCustomerMenu<CustomerMenuPayload>(cacheKey);
  if (cached) {
    return cached;
  }

  let loadPromise = inflightMenuLoads.get(cacheKey);
  if (!loadPromise) {
    loadPromise = (async () => {
      const payload = await buildCustomerMenuFromDatabase(queryTimings);
      await setCachedCustomerMenu(cacheKey, payload);
      return payload;
    })();
    inflightMenuLoads.set(cacheKey, loadPromise);
  }

  try {
    return await loadPromise;
  } finally {
    if (inflightMenuLoads.get(cacheKey) === loadPromise) {
      inflightMenuLoads.delete(cacheKey);
    }
  }
};
