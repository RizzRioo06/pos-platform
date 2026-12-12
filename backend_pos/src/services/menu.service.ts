import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { emitMenuUpdated } from "../socket";
import { ApiError } from "../utils/errors";
import { deleteFileIfExists, isAdminUploadPath, resolvePublicPath } from "../utils/file";
import * as dailyMenuService from "./dailyMenu.service";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

const menuItemInclude = {
  category: true,
  menuCategories: {
    include: { category: true },
  },
} as const;

const menuItemDetailsInclude = {
  category: true,
  menuCategories: {
    include: { category: true },
  },
  addOns: { include: { addOn: true } },
  modifierGroups: {
    where: { modifierGroup: { isActive: true } },
    include: {
      defaultModifierOption: {
        select: {
          id: true,
          nameEn: true,
          nameMy: true,
          nameTh: true,
          extraPrice: true,
          isActive: true,
        },
      },
      modifierGroup: {
        include: {
          options: {
            where: { isActive: true },
            select: {
              id: true,
              nameEn: true,
              nameMy: true,
              nameTh: true,
              extraPrice: true,
              isActive: true,
            },
          },
        },
      },
    },
  },
} as const;

const withCategories = (menuItem: any) => ({
  ...menuItem,
  categories: menuItem.menuCategories?.map((entry: { category: any }) => entry.category) ?? [],
});

const invalidateCustomerMenuCache = async () => {
  await invalidateRestaurantMenuCaches();
};

const normalizeCategoryIds = async (payload: { categoryId?: string; categoryIds?: string[] }) => {
  const sourceIds = payload.categoryIds?.length
    ? payload.categoryIds
    : payload.categoryId
      ? [payload.categoryId]
      : [];

  const categoryIds = Array.from(new Set(sourceIds.filter(Boolean)));
  if (categoryIds.length === 0) {
    throw new ApiError(400, "Select at least one category");
  }

  const activeCategories = await prisma.category.findMany({
    where: {
      id: { in: categoryIds },
      isActive: true,
    },
    select: { id: true },
  });

  if (activeCategories.length !== categoryIds.length) {
    throw new ApiError(400, "One or more categories not found or inactive");
  }

  return categoryIds;
};

export const listMenuPublic = async () => {
  return prisma.menuItem.findMany({
    where: { isActive: true },
    orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
    include: { category: true },
  });
};

export const listMenuAdmin = async () => {
  return prisma.menuItem.findMany({
    where: { isActive: true },
    orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
    include: { category: true },
  });
};

export const getMenuPublicById = async (id: string) => {
  const item = await prisma.menuItem.findFirst({
    where: { id, isActive: true },
    include: {
      category: true,
      addOns: { include: { addOn: true } },
      modifierGroups: {
        where: { modifierGroup: { isActive: true } },
        include: {
          modifierGroup: {
            include: { options: { where: { isActive: true } } },
          },
        },
      },
    },
  });

  if (!item) {
    throw new ApiError(404, "Menu item not found");
  }

  return item;
};

export const listMenuByCategoryPublic = async (categoryId: string) => {
  return prisma.menuItem.findMany({
    where: {
      categoryId,
      isActive: true,
    },
    orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
    include: { category: true },
  });
};

export const createMenuItem = async (payload: {
  categoryId: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  descriptionEn?: string;
  descriptionMy?: string;
  descriptionTh?: string;
  price: number;
  boxFeeEnabled?: boolean;
  boxFee?: number;
  imageUrl?: string;
  isAvailable?: boolean;
  allowAddOns?: boolean;
  allowModifiers?: boolean;
  hasStockTracking?: boolean;
  stock?: number;
}) => {
  const category = await prisma.category.findFirst({
    where: { id: payload.categoryId, isActive: true },
  });
  if (!category) {
    throw new ApiError(400, "Category not found or inactive");
  }

  // Validate stock tracking
  const hasStockTracking = payload.hasStockTracking ?? false;
  if (hasStockTracking && (payload.stock == null || payload.stock < 0)) {
    throw new ApiError(400, "Stock must be provided and non-negative when enabling stock tracking");
  }

  const data: any = {
    ...payload,
    price: new Prisma.Decimal(payload.price),
    boxFeeEnabled: payload.boxFeeEnabled ?? false,
    boxFee: new Prisma.Decimal((payload.boxFee ?? 5).toString()),
    isActive: true,
    isAvailable: payload.isAvailable ?? true,
    hasStockTracking,
  };

  // Only set stock fields if tracking is enabled
  if (hasStockTracking) {
    data.stock = payload.stock;
    data.initialStock = payload.stock;
  } else {
    data.stock = null;
    data.initialStock = null;
  }

  const created = await prisma.menuItem.create({ data });
  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return created;
};

export const updateMenuItem = async (
  id: string,
  payload: {
    categoryId?: string;
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
    descriptionEn?: string;
    descriptionMy?: string;
    descriptionTh?: string;
    price?: number;
    boxFeeEnabled?: boolean;
    boxFee?: number;
    imageUrl?: string;
    isAvailable?: boolean;
    allowAddOns?: boolean;
    allowModifiers?: boolean;
    hasStockTracking?: boolean;
    stock?: number;
  },
) => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  if (payload.categoryId) {
    const category = await prisma.category.findFirst({
      where: { id: payload.categoryId, isActive: true },
    });
    if (!category) {
      throw new ApiError(400, "Category not found or inactive");
    }
  }

  const data: Prisma.MenuItemUpdateInput = {
    ...payload,
  };

  if (payload.price !== undefined) {
    data.price = new Prisma.Decimal(payload.price);
  }
  if (payload.boxFeeEnabled !== undefined) {
    data.boxFeeEnabled = payload.boxFeeEnabled;
  }
  if (payload.boxFee !== undefined) {
    data.boxFee = new Prisma.Decimal(payload.boxFee);
  }

  // Handle stock tracking changes
  if (payload.hasStockTracking !== undefined) {
    data.hasStockTracking = payload.hasStockTracking;

    // If enabling stock tracking, require stock to be provided
    if (payload.hasStockTracking === true) {
      if (payload.stock == null || payload.stock < 0) {
        throw new ApiError(
          400,
          "Stock must be provided and non-negative when enabling stock tracking",
        );
      }
      data.stock = payload.stock;
      data.initialStock = payload.stock;
    } else {
      // If disabling stock tracking, set fields to null
      data.stock = null;
      data.initialStock = null;
    }
  } else if (payload.stock !== undefined) {
    // If stock tracking is already enabled, allow stock update
    if (existing.hasStockTracking) {
      if (payload.stock < 0) {
        throw new ApiError(400, "Stock must be non-negative");
      }
      data.stock = payload.stock;
      // Check if stock reaches 0, auto-set isAvailable to false
      if (payload.stock === 0) {
        data.isAvailable = false;
      }
    } else {
      throw new ApiError(400, "Stock tracking is not enabled for this menu item");
    }
  }

  if (payload.imageUrl && payload.imageUrl !== existing.imageUrl) {
    if (existing.imageUrl && isAdminUploadPath(existing.imageUrl)) {
      deleteFileIfExists(resolvePublicPath(existing.imageUrl));
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const menuItem = await tx.menuItem.update({
      where: { id },
      data,
    });

    if (payload.allowAddOns === false) {
      await tx.menuItemAddOn.deleteMany({ where: { menuItemId: id } });
    }

    if (payload.allowModifiers === false) {
      await tx.menuItemModifierGroup.deleteMany({ where: { menuItemId: id } });
    }

    return menuItem;
  });

  // If this is a daily item and availability changed, sync its linked modifier option
  if (existing.isDailyItem && payload.isAvailable !== undefined) {
    await dailyMenuService.syncDailyMenuAvailability(id, payload.isAvailable);
  }

  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return updated;
};

export const deleteMenuItem = async (id: string) => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  let result;
  if (existing.isDailyItem) {
    result = await dailyMenuService.deleteDailyMenuItem(id);
  } else {
    result = await prisma.menuItem.update({
      where: { id },
      data: { isActive: false },
    });
  }

  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return result;
};

export const setMenuAvailability = async (id: string, isAvailable: boolean) => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  const updated = await prisma.menuItem.update({
    where: { id },
    data: { isAvailable },
  });

  // If this is a daily item, sync its linked modifier option
  if (existing.isDailyItem) {
    await dailyMenuService.syncDailyMenuAvailability(id, isAvailable);
  }

  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated({ menuItemId: id, isAvailable });
  } catch {
    // socket not yet initialized (e.g. during tests)
  }

  return updated;
};

/**
 * Updates stock for a menu item.
 * Only works if stock tracking is enabled.
 * Auto-marks as unavailable if stock reaches 0.
 */
export const updateMenuItemStock = async (id: string, newStock: number) => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  if (!existing.hasStockTracking) {
    throw new ApiError(400, "Stock tracking is not enabled for this menu item");
  }

  if (newStock < 0) {
    throw new ApiError(400, "Stock must be non-negative");
  }

  const data: Prisma.MenuItemUpdateInput = {
    stock: newStock,
  };

  // Auto-mark unavailable if stock reaches 0
  if (newStock === 0) {
    data.isAvailable = false;
  }

  const updated = await prisma.menuItem.update({
    where: { id },
    data,
  });
  await invalidateCustomerMenuCache();
  return updated;
};

/**
 * Restocks a menu item to its initial stock amount.
 * Only works if stock tracking is enabled.
 */
export const restockMenuItem = async (id: string) => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  if (!existing.hasStockTracking) {
    throw new ApiError(400, "Stock tracking is not enabled for this menu item");
  }

  const updated = await prisma.menuItem.update({
    where: { id },
    data: {
      stock: existing.initialStock,
      isAvailable: true,
    },
  });
  await invalidateCustomerMenuCache();
  return updated;
};

/**
 * Decrements stock by 1. Used internally during order creation.
 * Only works if stock tracking is enabled.
 * Auto-marks as unavailable if stock reaches 0.
 */
export const decrementMenuItemStock = async (id: string): Promise<number | null> => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  // If stock tracking not enabled, return null
  if (!existing.hasStockTracking || existing.stock == null) {
    return null;
  }

  const newStock = existing.stock - 1;

  const data: Prisma.MenuItemUpdateInput = {
    stock: newStock,
  };

  // Auto-mark unavailable if stock reaches 0
  if (newStock <= 0) {
    data.isAvailable = false;
  }

  await prisma.menuItem.update({
    where: { id },
    data,
  });

  return newStock;
};

/**
 * Gets complete menu item details for editing/admin view.
 *
 * Includes:
 * - All menu fields (name, price, category, descriptions, image)
 * - Stock tracking fields
 * - Assigned add-ons with details
 * - Assigned modifier groups with options
 */
export const getMenuItemDetails = async (id: string) => {
  const menuItem = await prisma.menuItem.findUnique({
    where: { id },
    include: {
      category: true,
      addOns: {
        include: {
          addOn: {
            select: {
              id: true,
              nameEn: true,
              nameMy: true,
              nameTh: true,
              price: true,
              isActive: true,
            },
          },
        },
      },
      modifierGroups: {
        where: { modifierGroup: { isActive: true } },
        include: {
          defaultModifierOption: {
            select: {
              id: true,
              nameEn: true,
              nameMy: true,
              nameTh: true,
              extraPrice: true,
            },
          },
          modifierGroup: {
            include: {
              options: {
                where: { isActive: true },
                select: {
                  id: true,
                  nameEn: true,
                  nameMy: true,
                  nameTh: true,
                  extraPrice: true,
                  isActive: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!menuItem) {
    throw new ApiError(404, "Menu item not found");
  }

  // Transform the response to a cleaner format
  return {
    id: menuItem.id,
    categoryId: menuItem.categoryId,
    nameEn: menuItem.nameEn,
    nameMy: menuItem.nameMy,
    nameTh: menuItem.nameTh,
    descriptionEn: menuItem.descriptionEn,
    descriptionMy: menuItem.descriptionMy,
    descriptionTh: menuItem.descriptionTh,
    price: Number(menuItem.price),
    boxFeeEnabled: menuItem.boxFeeEnabled,
    boxFee: Number(menuItem.boxFee),
    imageUrl: menuItem.imageUrl,
    isAvailable: menuItem.isAvailable,
    isActive: menuItem.isActive,
    allowAddOns: menuItem.allowAddOns,
    allowModifiers: menuItem.allowModifiers,
    hasStockTracking: menuItem.hasStockTracking,
    stock: menuItem.stock,
    initialStock: menuItem.initialStock,
    category: menuItem.category,
    assignedAddOns: menuItem.addOns.map((assignment) => ({
      id: assignment.addOn.id,
      nameEn: assignment.addOn.nameEn,
      nameMy: assignment.addOn.nameMy,
      nameTh: assignment.addOn.nameTh,
      price: Number(assignment.addOn.price),
      isActive: assignment.addOn.isActive,
    })),
    assignedModifierGroups: menuItem.modifierGroups.map((assignment) => ({
      id: assignment.modifierGroup.id,
      nameEn: assignment.modifierGroup.nameEn,
      nameMy: assignment.modifierGroup.nameMy,
      nameTh: assignment.modifierGroup.nameTh,
      minSelection: assignment.minSelection,
      maxSelection: assignment.maxSelection,
      defaultModifierOptionId: assignment.defaultModifierOptionId,
      defaultModifierOption: assignment.defaultModifierOption
        ? {
            id: assignment.defaultModifierOption.id,
            nameEn: assignment.defaultModifierOption.nameEn,
            nameMy: assignment.defaultModifierOption.nameMy,
            nameTh: assignment.defaultModifierOption.nameTh,
            extraPrice: Number(assignment.defaultModifierOption.extraPrice),
          }
        : null,
      isActive: assignment.modifierGroup.isActive,
      options: assignment.modifierGroup.options.map((option) => ({
        id: option.id,
        nameEn: option.nameEn,
        nameMy: option.nameMy,
        nameTh: option.nameTh,
        extraPrice: Number(option.extraPrice),
        isActive: option.isActive,
      })),
    })),
  };
};
