import {
  scheduledCatalogItem,
  visibleCatalogItems,
  visibleModifierOptions,
} from "./catalogAvailability";
import { DayOfWeek } from "@prisma/client";
import { prisma } from "../config/prisma";
import {
  getCachedCustomerMenu,
  getCustomerMenuCacheKey,
  setCachedCustomerMenu,
} from "./customerMenuCache.service";

import { shopWeekday } from "../utils/shopCalendar";

const inflightMenuLoads = new Map<string, Promise<CustomerMenuPayload>>();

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
    sku: string | null;
    barcode: string | null;
    productCode: string | null;
    variantSize: string | null;
    variantColor: string | null;
    sendToKitchen: boolean;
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
  dayOfWeek: DayOfWeek,
): Promise<CustomerMenuPayload> => {
  const [categories, items, dailySpecials, activeAddOnAssignments, activeModifierAssignments] =
    await Promise.all([
      timed("category.findMany", queryTimings, () =>
        prisma.category.findMany({
          where: { isActive: true },
          orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            scheduledOnly: true,
            nameEn: true,
            nameMy: true,
            nameTh: true,
          },
        }),
      ),
      timed("menuItem.findMany.customerMenu", queryTimings, () =>
        prisma.menuItem.findMany({
          where: visibleCatalogItems(dayOfWeek),
          orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
          select: {
            id: true,
            categoryId: true,
            sku: true,
            barcode: true,
            productCode: true,
            variantSize: true,
            variantColor: true,
            sendToKitchen: true,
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
          where: { dayOfWeek, menuItem: scheduledCatalogItem },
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
              options: { some: visibleModifierOptions(dayOfWeek) },
            },
          },
          select: {
            menuItemId: true,
          },
          distinct: ["menuItemId"],
        }),
      ),
    ]);

  const visibleCategories = categories.filter((category) => !category.scheduledOnly);
  const activeAddOnItemIds = new Set(
    activeAddOnAssignments.map((assignment) => assignment.menuItemId),
  );
  const activeModifierItemIds = new Set(
    activeModifierAssignments.map((assignment) => assignment.menuItemId),
  );
  return {
    categories: visibleCategories,
    items: items.map((item) => ({
      ...item,
      price: toNumber(item.price),
      boxFee: toNumber(item.boxFee),
      hasActiveAddOns: activeAddOnItemIds.has(item.id),
      hasActiveModifiers: activeModifierItemIds.has(item.id),
    })),
    dailySpecialIds: dailySpecials.map((special) => special.menuItemId),
  };
};

export const getCustomerMenu = async () => {
  const dayOfWeek = shopWeekday();
  const cacheKey = getCustomerMenuCacheKey(undefined, undefined, dayOfWeek);
  const queryTimings: Array<{ name: string; durationMs: number }> = [];

  const cached = await getCachedCustomerMenu<CustomerMenuPayload>(cacheKey);
  if (cached) {
    return cached;
  }

  let loadPromise = inflightMenuLoads.get(cacheKey);
  if (!loadPromise) {
    loadPromise = (async () => {
      const payload = await buildCustomerMenuFromDatabase(queryTimings, dayOfWeek);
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
