import type { Prisma } from "@prisma/client";
import { getOrderingSettings } from "./orderingDefaults.service";
import { prisma } from "../config/prisma";
import { emitMenuUpdated } from "../socket";
import { ApiError } from "../utils/errors";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

export const createDailyMenuItem = async (data: {
  nameEn: string;
  nameMy: string;
  nameTh: string;
  categoryId: string;
  mainPrice: number;
  addOnPrice: number;
  modifierGroupId: string;
}) => {
  // 1. Validate category exists
  const category = await prisma.category.findFirst({
    where: { id: data.categoryId, isActive: true },
  });
  if (!category) {
    throw new ApiError(400, "Category not found or inactive");
  }

  // 2. Validate modifier group exists
  const modifierGroup = await prisma.modifierGroup.findFirst({
    where: { id: data.modifierGroupId, isActive: true },
  });
  if (!modifierGroup) {
    throw new ApiError(400, "Modifier group not found or inactive");
  }

  // 3. Create MenuItem with isDailyItem = true
  const menuItem = await prisma.menuItem.create({
    data: {
      nameEn: data.nameEn,
      nameMy: data.nameMy ?? data.nameEn,
      nameTh: data.nameTh ?? data.nameEn,
      price: data.mainPrice,
      boxFee: (await getOrderingSettings()).defaultBoxFee,
      categoryId: data.categoryId,
      isDailyItem: true,
      isActive: true,
      isAvailable: true,
      allowAddOns: true, // Daily items can have add-ons
      allowModifiers: false,
      hasStockTracking: false,
    },
  });

  // 4. Auto-create linked ModifierOption
  const modifierOption = await prisma.modifierOption.create({
    data: {
      nameEn: data.nameEn,
      nameMy: data.nameMy,
      nameTh: data.nameTh,
      extraPrice: data.addOnPrice,
      modifierGroupId: data.modifierGroupId,
      linkedMenuItemId: menuItem.id,
      isActive: true,
    },
  });

  await invalidateRestaurantMenuCaches();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return { menuItem, modifierOption };
};

/**
 * Sync availability between MenuItem and its linked ModifierOption
 * When a MenuItem marked as isDailyItem becomes unavailable,
 * its linked ModifierOption is automatically hidden (isActive = false)
 */
export const syncDailyMenuAvailability = async (
  tx: Prisma.TransactionClient,
  item: { id: string; isDailyItem: boolean },
  isAvailable: boolean,
) => {
  if (item.isDailyItem) {
    await tx.modifierOption.updateMany({
      where: {
        linkedMenuItemId: item.id,
        ...(isAvailable ? { linkedMenuItem: { isActive: true } } : {}),
      },
      data: { isActive: isAvailable },
    });
  }
};

/**
 * When deleting a MenuItem marked as isDailyItem,
 * also delete its linked ModifierOption
 */
export const deleteDailyMenuItem = async (tx: Prisma.TransactionClient, menuItemId: string) => {
  // Some relations cascade on deletion. Preserve operational history even
  // when the database itself would allow deleting it.
  const used = await tx.menuItem.findFirst({
    where: {
      id: menuItemId,
      OR: [
        { orderItems: { some: {} } },
        { linkedModifierOption: { orderItems: { some: {} } } },
        { stockMovements: { some: {} } },
        { dishAdjustments: { some: {} } },
        { productReceipts: { some: {} } },
        { purchaseLines: { some: {} } },
      ],
    },
    select: { id: true },
  });
  if (used)
    throw new ApiError(
      409,
      "This item has sales or stock history. Select it and choose Archive under Bulk actions.",
    );
  await tx.modifierOption.deleteMany({ where: { linkedMenuItemId: menuItemId } });
  return tx.menuItem.delete({ where: { id: menuItemId } });
};
