import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

export const listAddOns = async () => {
  return prisma.addOn.findMany({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
  });
};

export const getAddOnById = async (id: string) => {
  const addon = await prisma.addOn.findUnique({
    where: { id },
  });

  if (!addon) {
    throw new ApiError(404, "Add-on not found");
  }

  return addon;
};

export const createAddOn = async (payload: {
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
  price: number;
}) => {
  const created = await prisma.addOn.create({
    data: {
      nameEn: payload.nameEn,
      nameMy: payload.nameMy ?? payload.nameEn,
      nameTh: payload.nameTh ?? payload.nameEn,
      price: new Prisma.Decimal(payload.price),
      isActive: true,
    },
  });
  await invalidateRestaurantMenuCaches();
  return created;
};

export const updateAddOn = async (
  id: string,
  payload: {
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
    price?: number;
  },
) => {
  const existing = await prisma.addOn.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Add-on not found");
  }

  const data: Prisma.AddOnUpdateInput = {
    ...payload,
  };

  if (payload.price !== undefined) {
    data.price = new Prisma.Decimal(payload.price);
  }

  const updated = await prisma.addOn.update({
    where: { id },
    data,
  });
  await invalidateRestaurantMenuCaches();
  return updated;
};

export const deleteAddOn = async (id: string) => {
  const existing = await prisma.addOn.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Add-on not found");
  }

  const deleted = await prisma.addOn.update({
    where: { id },
    data: { isActive: false },
  });
  await invalidateRestaurantMenuCaches();
  return deleted;
};

export const getMenuItemAddOns = async (menuItemId: string) => {
  return prisma.menuItemAddOn.findMany({
    where: { menuItemId },
    include: {
      addOn: true,
    },
    orderBy: { addOn: { createdAt: "asc" } },
  });
};

export const assignAddOnsToMenuItem = async (menuItemId: string, addOnIds: string[]) => {
  // 1. Validate menu item exists
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    throw new ApiError(404, "Menu item not found");
  }

  // 2. Validate menu item allows add-ons
  if (!menuItem.allowAddOns) {
    throw new ApiError(400, "This menu item does not allow add-ons (allowAddOns = false)");
  }

  // 3. Validate all add-ons exist and are active
  const addOns = await prisma.addOn.findMany({
    where: {
      id: { in: addOnIds },
    },
  });

  if (addOns.length !== addOnIds.length) {
    throw new ApiError(400, "One or more add-ons not found");
  }

  const inactiveAddOns = addOns.filter((ao: any) => !ao.isActive);
  if (inactiveAddOns.length > 0) {
    throw new ApiError(400, "One or more add-ons are inactive");
  }

  // 4. Use transaction: delete old, create new
  const result = await prisma.$transaction(async (tx: any) => {
    // Delete all existing assignments
    await tx.menuItemAddOn.deleteMany({
      where: { menuItemId },
    });

    if (addOnIds.length > 0) {
      await tx.menuItemAddOn.createMany({
        data: addOnIds.map((addOnId) => ({
          menuItemId,
          addOnId,
        })),
      });
    }

    // Return the updated menu item with its add-ons
    return tx.menuItem.findUnique({
      where: { id: menuItemId },
      include: {
        addOns: {
          include: {
            addOn: true,
          },
        },
      },
    });
  });

  await invalidateRestaurantMenuCaches();
  return result;
};
