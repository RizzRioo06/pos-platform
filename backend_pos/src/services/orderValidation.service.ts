/**
 * Order Validation Service
 *
 * Validates incoming order data before creating an order.
 * Verifies menu items, add-ons, modifiers, and order type rules.
 * Returns normalized validated data with all necessary database records.
 */

import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import { isAutoScheduleOpen, isTableOpen } from "../utils/tableAvailability";

// ============================================================================
// Type Definitions
// ============================================================================

export type OrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";

export interface OrderItemInput {
  menuItemId: string;
  quantity: number;
  addOnIds?: string[];
  modifierOptionIds?: string[];
  customerNote?: string;
}

export interface CreateOrderValidationInput {
  orderType: OrderType;
  customerName?: string | null;
  orderNote?: string | null;
  tableId?: string | null;
  tableNumber?: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  deliverySessionId?: string | null;
  deliverySessionCode?: string | null;
  deliveryFee?: number | null;
  items: OrderItemInput[];
}

export interface ValidatedOrderItem {
  input: OrderItemInput;
  menuItem: any;
  addOns: any[];
  modifierOptions: any[];
}

export interface ValidatedCreateOrder {
  orderType: OrderType;
  customerName?: string | null;
  orderNote?: string | null;
  tableId?: string | null;
  tableNumber?: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  deliverySessionId?: string | null;
  deliverySessionCode?: string | null;
  deliveryFee: number;
  items: ValidatedOrderItem[];
}

type StockConflictAction = "REDUCE_QUANTITY" | "REMOVE_ITEM";

interface StockConflict {
  menuItemId: string;
  name: string;
  requestedQuantity: number;
  availableQuantity: number;
  action: StockConflictAction;
}

// ============================================================================
// Internal Helper Functions
// ============================================================================

/**
 * Normalizes a string value.
 * Returns trimmed non-empty strings, null for empty strings.
 */
function normalizeString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

/**
 * Normalizes a quantity value.
 * Returns 1 if value is invalid or less than 1.
 */
function normalizeQuantity(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 1) {
    return 1;
  }
  return num;
}

/**
 * Normalizes a numeric value.
 * Returns 0 if value is null, undefined, NaN, or negative.
 */
function normalizeNumber(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return 0;
  }
  return num;
}

function createStockConflict(
  menuItem: {
    id: string;
    nameEn: string;
    isAvailable?: boolean;
    stock: number | null;
  },
  requestedQuantity: number,
): StockConflict | null {
  const availableQuantity =
    menuItem.isAvailable === false ? 0 : Math.max(0, menuItem.stock ?? 0);

  if (availableQuantity >= requestedQuantity) {
    return null;
  }

  return {
    menuItemId: menuItem.id,
    name: menuItem.nameEn,
    requestedQuantity,
    availableQuantity,
    action: availableQuantity > 0 ? "REDUCE_QUANTITY" : "REMOVE_ITEM",
  };
}

function throwStockConflicts(stockConflicts: StockConflict[]): never {
  throw new ApiError(409, "Some cart items need to be updated before checkout.", [], {
    code: "STOCK_CONFLICT",
    details: { stockConflicts },
  });
}

async function validateTable(tableId?: string | null): Promise<any | null> {
  const normalizedTableId = normalizeString(tableId);
  if (!normalizedTableId) {
    return null;
  }

  const table = await prisma.table.findUnique({
    where: { id: normalizedTableId },
  });

  if (!table) {
    throw new ApiError(400, "Table not found");
  }

  if (!isTableOpen(table)) {
    throw new ApiError(400, "This table is currently closed");
  }

  return table;
}

// ============================================================================
// Exported Validation Functions
// ============================================================================

/**
 * Validates that a menu item exists and is available for ordering.
 *
 * Rules:
 * - Menu item must exist
 * - isActive must be true
 * - isAvailable must be true
 */
export async function validateMenuItem(menuItemId: string): Promise<any> {
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    throw new ApiError(400, "Menu item not found");
  }

  if (!menuItem.isActive) {
    throw new ApiError(400, "Menu item is not active");
  }

  if (!menuItem.isAvailable && !menuItem.hasStockTracking) {
    throw new ApiError(400, "Menu item is not available");
  }

  return menuItem;
}

/**
 * Validates that all selected add-ons are valid for the menu item.
 *
 * Rules:
 * - Menu item must allow add-ons (allowAddOns = true)
 * - Every add-on must exist
 * - Every add-on must be active
 * - Every add-on must be assigned to the menu item
 */
export async function validateAddOns(menuItemId: string, addOnIds: string[] = []): Promise<any[]> {
  // Empty add-ons case
  if (!addOnIds || addOnIds.length === 0) {
    return [];
  }

  // Load the menu item to check allowAddOns
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    throw new ApiError(400, "Menu item not found");
  }

  if (!menuItem.allowAddOns) {
    throw new ApiError(400, "This menu item does not allow add-ons");
  }

  // Query all selected add-ons
  const addOns = await prisma.addOn.findMany({
    where: {
      id: { in: addOnIds },
    },
  });

  // Check all add-ons exist
  if (addOns.length !== addOnIds.length) {
    throw new ApiError(400, "Add-on not found");
  }

  // Check all add-ons are active
  const inactiveAddOns = addOns.filter((ao: any) => !ao.isActive);
  if (inactiveAddOns.length > 0) {
    throw new ApiError(400, "Add-on is inactive");
  }

  // Check all add-ons are assigned to this menu item
  const assignments = await prisma.menuItemAddOn.findMany({
    where: {
      menuItemId,
      addOnId: { in: addOnIds },
    },
  });

  if (assignments.length !== addOnIds.length) {
    throw new ApiError(400, "Add-on is not assigned to this menu item");
  }

  return addOns;
}

/**
 * Validates that all selected modifier options are valid for the menu item.
 *
 * Rules:
 * - Menu item must allow modifiers (if options are selected)
 * - Every modifier option must exist
 * - Every modifier option must be active
 * - Every option must belong to a modifier group assigned to the menu item
 * - All required modifier groups must have at least one selected option
 */
export async function validateModifiers(
  menuItemId: string,
  modifierOptionIds: string[] = [],
): Promise<any[]> {
  // Load the menu item
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  if (!menuItem) {
    throw new ApiError(400, "Menu item not found");
  }

  if (new Set(modifierOptionIds).size !== modifierOptionIds.length) {
    throw new ApiError(400, "Duplicate modifier option is not allowed");
  }

  // Query all assigned modifier groups for this menu item (active only)
  const assignedGroups = await prisma.menuItemModifierGroup.findMany({
    where: {
      menuItemId,
      modifierGroup: {
        isActive: true,
      },
    },
    include: {
      modifierGroup: true,
    },
  });

  const assignedGroupIds = assignedGroups.map((ag: any) => ag.modifierGroupId);

  // Empty modifiers case
  if (!modifierOptionIds || modifierOptionIds.length === 0) {
    const missingRequiredGroup = assignedGroups.find((ag: any) => (ag.minSelection ?? 0) > 0);
    if (missingRequiredGroup) {
      throw new ApiError(400, "Required modifier group is missing");
    }
    return [];
  }

  // Check if menu item allows modifiers when options are selected
  if (!menuItem.allowModifiers) {
    throw new ApiError(400, "This menu item does not allow modifiers");
  }

  // Query all selected modifier options
  const modifierOptions = await prisma.modifierOption.findMany({
    where: {
      id: { in: modifierOptionIds },
    },
    include: {
      modifierGroup: true,
    },
  });

  // Check all options exist
  if (modifierOptions.length !== modifierOptionIds.length) {
    throw new ApiError(400, "Modifier option not found");
  }

  // Check all options are active
  const inactiveOptions = modifierOptions.filter((mo: any) => !mo.isActive);
  if (inactiveOptions.length > 0) {
    throw new ApiError(400, "Modifier option is inactive");
  }

  // Check all options belong to assigned groups
  for (const option of modifierOptions) {
    if (!assignedGroupIds.includes(option.modifierGroupId)) {
      throw new ApiError(400, "Modifier option is not assigned to this menu item");
    }
  }

  const selectedCountByGroup = new Map<string, number>();
  for (const option of modifierOptions) {
    selectedCountByGroup.set(
      option.modifierGroupId,
      (selectedCountByGroup.get(option.modifierGroupId) ?? 0) + 1,
    );
  }

  // Check per-group selection constraints
  for (const assignedGroup of assignedGroups) {
    const count = selectedCountByGroup.get(assignedGroup.modifierGroupId) ?? 0;
    const minSelection = assignedGroup.minSelection ?? 0;
    const maxSelection = assignedGroup.maxSelection ?? 1;

    if (count < minSelection || count > maxSelection) {
      throw new ApiError(400, "Modifier selection count is invalid");
    }
  }

  return modifierOptions;
}

/**
 * Validates order type and its specific requirements.
 *
 * Rules:
 * - items must not be empty
 * - DINE_IN: tableNumber is optional
 * - TAKEAWAY: customerName is recommended but not mandatory
 * - DELIVERY: deliveryAddress is required
 */
export function validateOrderType(input: CreateOrderValidationInput): void {
  // Check items are not empty
  if (!input.items || input.items.length === 0) {
    throw new ApiError(400, "Order must contain at least one item");
  }

  // Validate order type specific rules
  switch (input.orderType) {
    case "DELIVERY":
      if (!input.deliveryAddress || input.deliveryAddress.trim().length === 0) {
        throw new ApiError(400, "Delivery address is required");
      }
      break;

    case "DINE_IN":
      if (!input.tableId || input.tableId.trim().length === 0) {
        throw new ApiError(400, "Active table is required for dine-in orders");
      }
      break;

    case "TAKEAWAY":
      break;

    default:
      throw new ApiError(400, "Invalid order type");
  }
}

/**
 * Validates all order items with their add-ons and modifiers.
 *
 * Rules:
 * - Quantity is normalized (less than 1 becomes 1)
 * - Menu item is validated
 * - Add-ons are validated
 * - Modifiers are validated
 * - Original input is preserved (with normalized quantity)
 */
export async function validateOrderItems(items: OrderItemInput[]): Promise<ValidatedOrderItem[]> {
  const validatedItems: ValidatedOrderItem[] = [];
  const stockConflicts: StockConflict[] = [];

  for (const item of items) {
    // Normalize quantity
    const normalizedQuantity = normalizeQuantity(item.quantity);

    // Validate menu item
    const menuItem = await validateMenuItem(item.menuItemId);

    if (menuItem.hasStockTracking && (menuItem.stock != null || !menuItem.isAvailable)) {
      const stockConflict = createStockConflict(menuItem, normalizedQuantity);
      if (stockConflict) {
        stockConflicts.push(stockConflict);
        continue;
      }
    }

    // Validate add-ons
    const addOns = await validateAddOns(item.menuItemId, item.addOnIds);

    // Validate modifiers
    const modifierOptions = await validateModifiers(item.menuItemId, item.modifierOptionIds);

    const customerNote = normalizeString(item.customerNote);

    // Build normalized input
    const normalizedInput: OrderItemInput = {
      menuItemId: item.menuItemId,
      quantity: normalizedQuantity,
      ...(item.addOnIds && { addOnIds: item.addOnIds }),
      ...(item.modifierOptionIds && { modifierOptionIds: item.modifierOptionIds }),
      ...(customerNote && { customerNote }),
    };

    validatedItems.push({
      input: normalizedInput,
      menuItem,
      addOns,
      modifierOptions,
    });
  }

  if (stockConflicts.length > 0) {
    throwStockConflicts(stockConflicts);
  }

  return validatedItems;
}

/**
 * Validates complete order data before creation.
 *
 * This is the main validation function called by order.service.ts.
 *
 * Rules:
 * - Validate order type
 * - Validate all items
 * - Normalize deliveryFee (null/undefined/negative becomes 0)
 * - Return complete validated order object
 */
export async function validateCreateOrder(
  input: CreateOrderValidationInput,
  publicOrder = false,
): Promise<ValidatedCreateOrder> {
  // Validate order type first
  validateOrderType(input);

  // Public takeaway from a table QR also requires an open table. Only dine-in
  // orders keep the table association when the order is saved.
  const table =
    input.orderType === "DINE_IN" || (publicOrder && input.tableId)
      ? await validateTable(input.tableId)
      : null;
  if (publicOrder && !table && !isAutoScheduleOpen() && !env.DEMO_MODE) {
    throw new ApiError(400, "The shop is currently closed for online ordering.", [], {
      code: "SHOP_CLOSED",
    });
  }

  const validatedItems = await validateOrderItems(input.items);

  // Normalize delivery fee
  const normalizedDeliveryFee =
    input.orderType === "DELIVERY" ? normalizeNumber(input.deliveryFee ?? 10) : normalizeNumber(input.deliveryFee);

  return {
    orderType: input.orderType,
    customerName: normalizeString(input.customerName),
    customerPhone: normalizeString(input.customerPhone),
    orderNote: normalizeString(input.orderNote),
    tableId: table?.id ?? null,
    tableNumber: table?.name ?? normalizeString(input.tableNumber),
    deliveryAddress: normalizeString(input.deliveryAddress),
    deliverySessionId: normalizeString(input.deliverySessionId),
    deliverySessionCode: normalizeString(input.deliverySessionCode),
    deliveryFee: normalizedDeliveryFee,
    items: validatedItems,
  };
}
