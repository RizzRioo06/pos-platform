import { visibleModifierOptions, withVisibleDefault } from "./catalogAvailability";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

// Modifier Group Functions

export const listModifierGroups = async (includeInactive = false) => {
  return prisma.modifierGroup.findMany({
    ...(includeInactive ? {} : { where: { isActive: true } }),
    include: {
      options: {
        ...(includeInactive ? {} : { where: visibleModifierOptions() }),
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
};

export const getModifierGroupById = async (id: string) => {
  const group = await prisma.modifierGroup.findUnique({
    where: { id },
    include: {
      options: {
        where: visibleModifierOptions(),
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!group) {
    throw new ApiError(404, "Modifier group not found");
  }

  return group;
};

export const createModifierGroup = async (payload: {
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
}) => {
  const created = await prisma.modifierGroup.create({
    data: {
      nameEn: payload.nameEn,
      nameMy: payload.nameMy ?? payload.nameEn,
      nameTh: payload.nameTh ?? payload.nameEn,
      isActive: true,
    },
  });
  await invalidateRestaurantMenuCaches();
  return created;
};

export const updateModifierGroup = async (
  id: string,
  payload: {
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
    isActive?: boolean;
  },
) => {
  const existing = await prisma.modifierGroup.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Modifier group not found");
  }

  const updated = await prisma.modifierGroup.update({
    where: { id },
    data: payload,
  });
  await invalidateRestaurantMenuCaches();
  return updated;
};

export const deleteModifierGroup = async (id: string) => {
  const existing = await prisma.modifierGroup.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Modifier group not found");
  }

  const deleted = await prisma.$transaction(async (tx) => {
    await tx.menuItemModifierGroup.deleteMany({
      where: { modifierGroupId: id },
    });

    return tx.modifierGroup.update({
      where: { id },
      data: { isActive: false },
    });
  });
  await invalidateRestaurantMenuCaches();
  return deleted;
};

// Modifier Option Functions

export const createModifierOption = async (
  groupId: string,
  payload: {
    nameEn: string;
    nameMy?: string;
    nameTh?: string;
    extraPrice?: number;
    orderIndex?: number;
  },
) => {
  const group = await prisma.modifierGroup.findUnique({
    where: { id: groupId },
  });

  if (!group) {
    throw new ApiError(404, "Modifier group not found");
  }

  if (!group.isActive) {
    throw new ApiError(400, "Modifier group is inactive");
  }

  const maxOrderIndex = await prisma.modifierOption.aggregate({
    where: { modifierGroupId: groupId },
    _max: { orderIndex: true },
  });

  const created = await prisma.modifierOption.create({
    data: {
      modifierGroupId: groupId,
      nameEn: payload.nameEn,
      nameMy: payload.nameMy ?? payload.nameEn,
      nameTh: payload.nameTh ?? payload.nameEn,
      extraPrice: payload.extraPrice
        ? new Prisma.Decimal(payload.extraPrice)
        : new Prisma.Decimal(0),
      orderIndex: payload.orderIndex ?? (maxOrderIndex._max?.orderIndex ?? -1) + 1,
      isActive: true,
    },
  });
  await invalidateRestaurantMenuCaches();
  return created;
};

export const updateModifierOption = async (
  id: string,
  payload: {
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
    extraPrice?: number;
    orderIndex?: number;
    isActive?: boolean;
  },
) => {
  const existing = await prisma.modifierOption.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Modifier option not found");
  }

  const data: any = {};
  if (payload.nameEn !== undefined) data.nameEn = payload.nameEn;
  if (payload.nameMy !== undefined) data.nameMy = payload.nameMy;
  if (payload.nameTh !== undefined) data.nameTh = payload.nameTh;
  if (payload.isActive !== undefined) data.isActive = payload.isActive;
  if (payload.extraPrice !== undefined) data.extraPrice = new Prisma.Decimal(payload.extraPrice);
  if (payload.orderIndex !== undefined) data.orderIndex = payload.orderIndex;

  const updated = await prisma.modifierOption.update({
    where: { id },
    data,
  });
  await invalidateRestaurantMenuCaches();
  return updated;
};

export const deleteModifierOption = async (id: string) => {
  const existing = await prisma.modifierOption.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Modifier option not found");
  }

  const deleted = await prisma.modifierOption.update({ where: { id }, data: { isActive: false } });
  await invalidateRestaurantMenuCaches();
  return deleted;
};

// Menu Item Modifier Assignment Functions

export const getMenuItemModifiers = async (menuItemId: string, includeInactive = false) => {
  const assignments = await prisma.menuItemModifierGroup.findMany({
    where: includeInactive ? { menuItemId } : { menuItemId, modifierGroup: { isActive: true } },
    include: {
      defaultModifierOption: true,
      modifierGroup: {
        include: {
          options: {
            ...(includeInactive ? {} : { where: visibleModifierOptions() }),
            orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          },
        },
      },
    },
    orderBy: { modifierGroup: { createdAt: "asc" } },
  });
  return includeInactive ? assignments : assignments.map(withVisibleDefault);
};

type ModifierGroupAssignmentInput = {
  modifierGroupId: string;
  minSelection?: number;
  maxSelection?: number;
  defaultModifierOptionId?: string | null;
};

const normalizeAssignments = (
  modifierGroupIds?: string[],
  assignments?: ModifierGroupAssignmentInput[],
): ModifierGroupAssignmentInput[] => {
  if (assignments && assignments.length > 0) {
    const deduped = new Map<string, ModifierGroupAssignmentInput>();
    for (const assignment of assignments) {
      deduped.set(assignment.modifierGroupId, assignment);
    }
    return Array.from(deduped.values());
  }

  if (!modifierGroupIds || modifierGroupIds.length === 0) {
    return [];
  }

  return [...new Set(modifierGroupIds)].map((modifierGroupId) => ({
    modifierGroupId,
    minSelection: 0,
    maxSelection: 1,
    defaultModifierOptionId: null,
  }));
};

export const assignModifierGroupsToMenuItem = async (
  menuItemId: string,
  payload: {
    modifierGroupIds?: string[];
    assignments?: ModifierGroupAssignmentInput[];
  },
) => {
  const assignments = normalizeAssignments(payload.modifierGroupIds, payload.assignments);
  const uniqueModifierGroupIds = [...new Set(assignments.map((assignment) => assignment.modifierGroupId))];
  // 1. Validate menu item exists
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    throw new ApiError(404, "Menu item not found");
  }

  // 2. Validate menu item allows modifiers
  if (!menuItem.allowModifiers) {
    throw new ApiError(400, "This menu item does not allow modifiers (allowModifiers = false)");
  }

  // 3. Validate all modifier groups exist and are active
  const modifierGroups = await prisma.modifierGroup.findMany({
    where: {
      id: { in: uniqueModifierGroupIds },
    },
  });

  if (modifierGroups.length !== uniqueModifierGroupIds.length) {
    throw new ApiError(400, "One or more modifier groups not found");
  }

  const inactiveGroups = modifierGroups.filter((g: any) => !g.isActive);
  if (inactiveGroups.length > 0) {
    throw new ApiError(400, "One or more modifier groups are inactive");
  }

  for (const assignment of assignments) {
    const minSelection = assignment.minSelection ?? 0;
    const maxSelection = assignment.maxSelection ?? 1;

    if (minSelection < 0) {
      throw new ApiError(400, "minSelection must be greater than or equal to 0");
    }

    if (maxSelection < minSelection) {
      throw new ApiError(400, "maxSelection must be greater than or equal to minSelection");
    }

    if (assignment.defaultModifierOptionId && maxSelection < 1) {
      throw new ApiError(400, "defaultModifierOptionId requires maxSelection to be at least 1");
    }

    if (assignment.defaultModifierOptionId) {
      const option = await prisma.modifierOption.findUnique({
        where: { id: assignment.defaultModifierOptionId },
      });

      if (!option) {
        throw new ApiError(400, "Default modifier option not found");
      }

      if (!option.isActive) {
        throw new ApiError(400, "Default modifier option is inactive");
      }

      if (option.modifierGroupId !== assignment.modifierGroupId) {
        throw new ApiError(400, "Default modifier option does not belong to the assigned modifier group");
      }
    }
  }

  // 4. Use transaction: delete old, create new
  const result = await prisma.$transaction(async (tx: any) => {
    // Delete all existing assignments
    await tx.menuItemModifierGroup.deleteMany({
      where: { menuItemId },
    });

    if (assignments.length > 0) {
      for (const assignment of assignments) {
        await tx.menuItemModifierGroup.create({
          data: {
            menuItemId,
            modifierGroupId: assignment.modifierGroupId,
            minSelection: assignment.minSelection ?? 0,
            maxSelection: assignment.maxSelection ?? 1,
            defaultModifierOptionId: assignment.defaultModifierOptionId ?? null,
          },
        });
      }
    }

    // Return the updated menu item with its modifier groups
    return tx.menuItem.findUnique({
      where: { id: menuItemId },
      include: {
        modifierGroups: {
          include: {
            defaultModifierOption: true,
            modifierGroup: {
              include: {
                options: {
                  where: { isActive: true },
                  orderBy: { createdAt: "asc" },
                },
              },
            },
          },
        },
      },
    });
  });

  await invalidateRestaurantMenuCaches();
  return result;
};
