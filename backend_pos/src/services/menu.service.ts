import {
  visibleCatalogItems,
  visibleModifierOptions,
  withVisibleDefault,
} from "./catalogAvailability";
import { shopWeekday } from "../utils/shopCalendar";
import { recordMovement, recordOpeningStock } from "./stockMovement";
import type { PurchaseDelivery } from "./purchaseOrder.service";
import type { StockReceipt } from "../validators/menu.validator";
import { recordAuditEvent } from "./auditLog.service";
import { lockShopOrders } from "./orderLock";
import {
  prepareProduct,
  catalogConflict,
  committedCatalogItems,
  type CatalogFields,
} from "./catalog.service";
import { getOrderingSettings } from "./orderingDefaults.service";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { emitMenuUpdated } from "../socket";
import { ApiError } from "../utils/errors";
import * as dailyMenuService from "./dailyMenu.service";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";

const invalidateCustomerMenuCache = async () => {
  await invalidateRestaurantMenuCaches();
};

export const listMenuPublic = async () => {
  return prisma.menuItem.findMany({
    where: visibleCatalogItems(),
    orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
    include: { category: true },
  });
};

export const listMenuAdmin = async (includeArchived = false) => {
  return prisma.menuItem.findMany({
    where: includeArchived ? {} : { isActive: true },
    orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
    include: { category: true },
  });
};

export const getMenuPublicById = async (id: string) => {
  const day = shopWeekday();
  const item = await prisma.menuItem.findFirst({
    where: { id, ...visibleCatalogItems(day) },
    include: {
      category: true,
      addOns: { include: { addOn: true } },
      modifierGroups: {
        where: { modifierGroup: { isActive: true } },
        include: {
          modifierGroup: {
            include: { options: { where: visibleModifierOptions(day) } },
          },
        },
      },
    },
  });

  if (!item) {
    throw new ApiError(404, "Menu item not found");
  }

  return { ...item, modifierGroups: item.modifierGroups.map(withVisibleDefault) };
};

export const listMenuByCategoryPublic = async (categoryId: string) => {
  return prisma.menuItem.findMany({
    where: {
      categoryId,
      ...visibleCatalogItems(),
    },
    orderBy: [{ category: { orderIndex: "asc" } }, { createdAt: "asc" }],
    include: { category: true },
  });
};

export type NewMenuItem = CatalogFields & {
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
};

export function menuCreateData(payload: NewMenuItem, defaultBoxFee: number) {
  // Validate stock tracking
  const hasStockTracking = payload.hasStockTracking ?? false;
  if (hasStockTracking && (payload.stock == null || payload.stock < 0)) {
    throw new ApiError(400, "Stock must be provided and non-negative when enabling stock tracking");
  }

  const data: Prisma.MenuItemUncheckedCreateInput = {
    ...payload,
    price: new Prisma.Decimal(payload.price),
    boxFeeEnabled: payload.boxFeeEnabled ?? false,
    boxFee: new Prisma.Decimal(payload.boxFee ?? defaultBoxFee),
    isActive: true,
    isAvailable: payload.isAvailable ?? true,
    hasStockTracking,
  };

  // Only set stock fields if tracking is enabled
  if (hasStockTracking) {
    data.stock = payload.stock ?? null;
    data.initialStock = payload.initialStock ?? payload.stock ?? null;
    if (payload.stock === 0) data.isAvailable = false;
  } else {
    data.stock = null;
    data.initialStock = null;
  }

  return data;
}

export const createMenuItem = async (payload: NewMenuItem, actorId?: string) => {
  const category = await prisma.category.findFirst({
    where: { id: payload.categoryId, isActive: true },
  });
  if (!category) {
    throw new ApiError(400, "Category not found or inactive");
  }

  const data = menuCreateData(
    payload,
    payload.boxFee ?? (await getOrderingSettings()).defaultBoxFee,
  );
  const created = await prisma
    .$transaction(async (tx) => {
      await lockShopOrders(tx);
      const item = await tx.menuItem.create({
        data: { ...data, ...(await prepareProduct(tx, payload)) },
      });
      await recordOpeningStock(tx, item, actorId);
      return item;
    })
    .catch(catalogConflict);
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
  payload: CatalogFields & {
    expectedStock?: number | null;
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
  actorId?: string,
  action: "STOCK_ADJUSTED" | "RESTOCKED" = "STOCK_ADJUSTED",
) => {
  const { expectedStock, ...values } = payload;
  const updated = await prisma
    .$transaction(async (tx) => {
      await lockShopOrders(tx);
      const existing = await tx.menuItem.findUnique({ where: { id } });
      if (!existing) throw new ApiError(404, "Menu item not found");
      if (expectedStock !== undefined && existing.stock !== expectedStock)
        throw new ApiError(
          409,
          "Stock changed while editing. Reopen the item and review its quantity.",
        );
      if (
        values.categoryId &&
        !(await tx.category.findFirst({ where: { id: values.categoryId, isActive: true } }))
      )
        throw new ApiError(400, "Category not found or inactive");
      const disablesTracking = existing.hasStockTracking && values.hasStockTracking === false;
      const changesSku = values.sku !== undefined && values.sku !== existing.sku;
      if (
        (disablesTracking || changesSku) &&
        (await committedCatalogItems(tx, [existing.id])).has(existing.id)
      )
        throw new ApiError(
          409,
          "Finish outstanding orders and purchases before changing the SKU or disabling tracking.",
        );
      const data: Prisma.MenuItemUncheckedUpdateInput = {
        ...values,
        ...(await prepareProduct(tx, values, existing)),
      };
      if (values.hasStockTracking === false) {
        data.stock = null;
        data.initialStock = null;
      } else if (
        values.stock !== undefined ||
        values.hasStockTracking ||
        values.initialStock !== undefined
      ) {
        if (!(values.hasStockTracking ?? existing.hasStockTracking))
          throw new ApiError(400, "Enable tracking before editing stock.");
        if (!existing.hasStockTracking && values.stock === undefined)
          throw new ApiError(400, "Enter current stock.");
        data.initialStock = values.initialStock ?? existing.initialStock ?? values.stock ?? null;
        if (values.stock === 0) data.isAvailable = false;
        else if (values.stock && existing.stock === 0 && values.isAvailable === undefined)
          data.isAvailable = true;
      }
      if (
        values.isAvailable &&
        (values.hasStockTracking ?? existing.hasStockTracking) &&
        !(values.stock ?? existing.stock)
      )
        throw new ApiError(409, "Add stock before making this item available.");
      const item = await tx.menuItem.update({
        where: { id, ...(expectedStock !== undefined ? { stock: expectedStock } : {}) },
        data,
      });
      if (values.allowAddOns === false)
        await tx.menuItemAddOn.deleteMany({ where: { menuItemId: id } });
      if (values.allowModifiers === false)
        await tx.menuItemModifierGroup.deleteMany({ where: { menuItemId: id } });
      if (existing.isAvailable !== item.isAvailable || values.isAvailable !== undefined)
        await dailyMenuService.syncDailyMenuAvailability(tx, item, item.isAvailable);
      if (existing.stock !== item.stock) {
        await recordMovement(tx, item, {
          kind: action,
          before: existing.stock,
          after: item.stock,
          actorId,
        });
        await recordAuditEvent(tx, actorId, id, {
          entityType: "MenuItem",
          action,
          details: { before: existing.stock, after: item.stock },
        });
      }
      return item;
    })
    .catch(catalogConflict);

  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return updated;
};

export const deleteMenuItem = async (id: string) => {
  const result = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const existing = await tx.menuItem.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Menu item not found");
    if ((await committedCatalogItems(tx, [existing.id])).has(existing.id))
      throw new ApiError(409, "Finish outstanding orders and purchases before removing this item.");
    if (existing.isDailyItem) return dailyMenuService.deleteDailyMenuItem(tx, id);
    return tx.menuItem.update({ where: { id }, data: { isActive: false } });
  });

  await invalidateCustomerMenuCache();
  try {
    emitMenuUpdated();
  } catch {
    /* socket not ready */
  }
  return result;
};

export const setMenuAvailability = (id: string, isAvailable: boolean) =>
  updateMenuItem(id, { isAvailable });

/**
 * Updates stock for a menu item.
 * Only works if stock tracking is enabled.
 * Auto-marks as unavailable if stock reaches 0.
 */
export const updateMenuItemStock = (
  id: string,
  stock: number,
  expectedStock?: number,
  actorId?: string,
) =>
  updateMenuItem(id, { stock, ...(expectedStock === undefined ? {} : { expectedStock }) }, actorId);

/**
 * Restocks a menu item to its initial stock amount.
 * Only works if stock tracking is enabled.
 */
export const restockMenuItem = async (id: string, actorId?: string) => {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(404, "Menu item not found");
  }

  if (!existing.hasStockTracking) {
    throw new ApiError(400, "Stock tracking is not enabled for this menu item");
  }

  if (existing.initialStock == null) throw new ApiError(400, "No restock target is configured.");
  if ((existing.stock ?? 0) >= existing.initialStock) return existing;
  return updateMenuItem(
    id,
    {
      stock: existing.initialStock,
      expectedStock: existing.stock,
      isAvailable: existing.initialStock > 0,
    },
    actorId,
    "RESTOCKED",
  );
};

// A delivery reference is unique per item. Hold the same lock used by checkout
// through both the duplicate check and the stock movement.
export const receiveStock = (id: string, input: StockReceipt, actorId: string) =>
  postDelivery({ id, input }, actorId);
export const receivePurchaseLine = (delivery: PurchaseDelivery, actorId: string) =>
  postDelivery(delivery, actorId);

async function postDelivery(
  delivery: PurchaseDelivery | { id: string; input: StockReceipt },
  actorId: string,
) {
  const result = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const line =
      "lineId" in delivery
        ? await tx.purchaseLine.findUnique({
            where: { id: delivery.lineId },
            include: { purchaseOrder: true },
          })
        : null;
    if ("lineId" in delivery && !line) throw new ApiError(404, "Purchase line not found.");
    const { id, input } =
      "input" in delivery
        ? delivery
        : {
            id: line!.menuItemId,
            input: {
              reference: delivery.reference,
              quantity: delivery.quantity,
              sku: line!.sku,
              supplierId: line!.purchaseOrder.supplierId,
              unitCost: line!.unitCost.toNumber(),
            },
          };
    const item = await tx.menuItem.findUnique({ where: { id } });
    if (!item || !item.isActive) throw new ApiError(404, "Active item not found.");
    if (item.sku !== input.sku) throw new ApiError(409, "The SKU changed. Reopen the catalog.");
    if (!item.hasStockTracking || item.stock === null)
      throw new ApiError(409, "Enable stock tracking before receiving a delivery.");
    const previous = await tx.productReceipt.findUnique({
      where: { menuItemId_reference: { menuItemId: id, reference: input.reference } },
    });
    // Pre-supplier receipts exist only in the original stock audit log.
    const legacy = previous
      ? null
      : await tx.auditEvent.findFirst({
          where: {
            entityType: "MenuItem",
            entityId: id,
            action: "STOCK_RECEIVED",
            details: { path: ["reference"], equals: input.reference },
          },
          select: { details: true },
        });
    const receipt = previous ?? (legacy?.details as StockReceipt | undefined);
    if (receipt) {
      const costMatches =
        previous?.unitCost != null
          ? input.unitCost != null && previous.unitCost.equals(input.unitCost)
          : input.unitCost == null;
      if (
        (previous?.purchaseLineId ?? null) !== (line?.id ?? null) ||
        receipt.quantity !== input.quantity ||
        receipt.sku !== input.sku ||
        (previous?.supplierId ?? null) !== (input.supplierId ?? null) ||
        !costMatches
      )
        throw new ApiError(
          409,
          "This reference already has a different receipt. Check the stock history.",
        );
      return { item, duplicate: true };
    }
    if (line && "lineId" in delivery) {
      if (
        line.purchaseOrder.closedAt ||
        line.received !== delivery.expectedReceived ||
        input.quantity > line.quantity - line.received
      )
        throw new ApiError(
          409,
          "Order closed, delivery changed or quantity exceeds the balance. Refresh the purchase.",
        );
      await tx.purchaseLine.update({
        where: { id: line.id },
        data: { received: { increment: input.quantity } },
      });
    }
    const supplier = input.supplierId
      ? await tx.supplier.findUnique({
          where: { id: input.supplierId },
          select: { name: true, isActive: true },
        })
      : null;
    if (input.supplierId && !supplier?.isActive)
      throw new ApiError(
        409,
        "Select an active supplier. Reopen the delivery to refresh the list.",
      );
    if (item.stock > 2147483647 - input.quantity) throw new ApiError(400, "Stock limit exceeded.");
    const updated = await tx.menuItem.update({
      where: { id },
      data: {
        stock: { increment: input.quantity },
        ...(item.stock === 0 ? { isAvailable: true } : {}),
      },
    });
    if (item.stock === 0) await dailyMenuService.syncDailyMenuAvailability(tx, item, true);
    await recordMovement(tx, item, {
      kind: "STOCK_RECEIVED",
      before: item.stock,
      after: updated.stock,
      actorId,
      reference: input.reference,
    });
    const received = await tx.productReceipt.create({
      data: {
        menuItemId: id,
        purchaseLineId: line?.id ?? null,
        itemName: item.nameEn,
        sku: item.sku,
        quantity: input.quantity,
        reference: input.reference,
        supplierId: input.supplierId ?? null,
        supplierName: supplier?.name ?? null,
        unitCost: input.unitCost ?? null,
        actorId,
      },
    });
    await recordAuditEvent(tx, actorId, id, {
      entityType: "MenuItem",
      action: "STOCK_RECEIVED",
      details: {
        receiptId: received.id,
        before: item.stock,
        after: item.stock + input.quantity,
        quantity: input.quantity,
        reference: input.reference,
        sku: item.sku,
      },
    });
    return { item: updated, duplicate: false };
  });
  if (!result.duplicate) {
    await invalidateCustomerMenuCache();
    try {
      emitMenuUpdated();
    } catch {
      /* The committed count is available on reload. */
    }
  }
  return result;
}

/** Atomic single-unit deduction for callers outside the order service. */
export const decrementMenuItemStock = async (id: string) => {
  const remaining = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const item = await tx.menuItem.findUnique({ where: { id } });
    if (!item) throw new ApiError(404, "Menu item not found");
    if (!item.hasStockTracking) return null;
    if (!item.stock || item.stock < 1) throw new ApiError(409, "Out of stock");
    const changed = await tx.menuItem.updateMany({
      where: { id, stock: item.stock },
      data: { stock: { decrement: 1 }, ...(item.stock === 1 ? { isAvailable: false } : {}) },
    });
    if (!changed.count) throw new ApiError(409, "Stock changed. Try again.");
    if (item.stock === 1) await dailyMenuService.syncDailyMenuAvailability(tx, item, false);
    await recordMovement(tx, item, {
      kind: "STOCK_ADJUSTED",
      before: item.stock,
      after: item.stock - 1,
    });
    return item.stock - 1;
  });
  await invalidateCustomerMenuCache();
  return remaining;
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

  // This projection belongs only to the authenticated admin details endpoint.
  const edits = await prisma.auditEvent.findMany({
    where: {
      entityType: "MenuItem",
      entityId: id,
      action: { in: ["STOCK_ADJUSTED", "RESTOCKED", "STOCK_RECEIVED"] },
    },
    select: { id: true, action: true, actorId: true, createdAt: true, details: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 10,
  });
  const actorIds = edits.flatMap((row) => (row.actorId ? [row.actorId] : []));
  const users = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(users.map((user) => [user.id, user.name]));
  return {
    stockHistory: edits.map(({ id, action, actorId, createdAt, details }) => {
      const { before, after } = details as { before: number | null; after: number | null };
      return {
        id,
        action,
        createdAt,
        before,
        after,
        ...(action === "STOCK_RECEIVED" ? { reference: (details as StockReceipt).reference } : {}),
        actor: actorId ? (names.get(actorId) ?? "Former staff") : "System",
      };
    }),
    id: menuItem.id,
    categoryId: menuItem.categoryId,
    sku: menuItem.sku,
    barcode: menuItem.barcode,
    productCode: menuItem.productCode,
    variantSize: menuItem.variantSize,
    variantColor: menuItem.variantColor,
    sendToKitchen: menuItem.sendToKitchen,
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
