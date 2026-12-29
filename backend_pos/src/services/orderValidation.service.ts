import { createStockConflict, throwStockConflicts, type StockConflict } from "./orderStock";
import type { CreateOrderInput, OrderItemInput } from "../validators/order.validator";
import type { MenuItem } from "@prisma/client";
import { loadOrderOptions, type ValidatedOptions } from "./orderOptions";
/**
 * Order Validation Service
 *
 * Validates incoming order data before creating an order.
 * Verifies menu items, add-ons, modifiers, and order type rules.
 * Returns normalized validated data with all necessary database records.
 */

import { getOrderingSettings } from "./orderingDefaults.service";
import type { OrderingSettings } from "../validators/settings.validator";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import { isAutoScheduleOpen, isTableOpen } from "../utils/tableAvailability";

// ============================================================================
// Type Definitions
// ============================================================================

export type { OrderItemInput };
export type OrderType = CreateOrderInput["orderType"];
export type CreateOrderValidationInput = CreateOrderInput;

export interface ValidatedOrderItem extends ValidatedOptions {
  input: OrderItemInput;
  menuItem: MenuItem;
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

async function validateTable(settings: OrderingSettings, tableId?: string | null) {
  if (settings.tableOrdering === false)
    throw new ApiError(409, "Table ordering is currently off. Start a counter order instead.");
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

  if (table.deliveryLink || !isTableOpen(table, settings)) {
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
export async function validateMenuItem(menuItemId: string) {
  const menuItem = await prisma.menuItem.findUnique({
    where: { id: menuItemId },
  });

  return checkMenuItem(menuItem);
}

function checkMenuItem(menuItem: MenuItem | null | undefined) {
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
export async function validateOrderItems(
  items: OrderItemInput[],
  legacyRetry = false,
): Promise<ValidatedOrderItem[]> {
  const validatedItems: ValidatedOrderItem[] = [];
  const stockConflicts: StockConflict[] = [];

  // Load each product and its active rules once per cart. Keep the catalog
  // and stock rechecks inside the locked transaction before writing.
  const products = await prisma.menuItem.findMany({
    where: { id: { in: [...new Set(items.map((item) => item.menuItemId))] } },
    include: { modifierGroups: { where: { modifierGroup: { isActive: true } } } },
  });
  const byId = new Map(products.map((product) => [product.id, product]));

  // Older retry keys include the original per-line query order in their payload.
  const cartOptions = legacyRetry ? null : await loadOrderOptions(prisma, items);
  for (const item of items) {
    // Normalize quantity
    const normalizedQuantity = normalizeQuantity(item.quantity);

    // Validate menu item
    const loaded = byId.get(item.menuItemId.toLowerCase());
    if (!loaded) throw new ApiError(400, "Menu item not found");
    // Preserve the pre-existing payload used to resolve older idempotency keys.
    const { modifierGroups: _rules, ...menuItem } = loaded;
    checkMenuItem(menuItem);

    if (menuItem.hasStockTracking && (menuItem.stock != null || !menuItem.isAvailable)) {
      const stockConflict = createStockConflict(menuItem, normalizedQuantity);
      if (stockConflict) {
        stockConflicts.push(stockConflict);
        continue;
      }
    }

    const resolveOptions = cartOptions ?? (await loadOrderOptions(prisma, [item]));
    const { addOns, modifierOptions } = resolveOptions(loaded, item);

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
 * - Apply the shop delivery fee to customer orders and preserve staff overrides
 * - Return complete validated order object
 */
export async function validateCreateOrder(
  input: CreateOrderValidationInput,
  publicOrder = false,
  currentSettings?: OrderingSettings,
  legacyRetry = false,
): Promise<ValidatedCreateOrder> {
  // Validate order type first
  validateOrderType(input);
  const settings = currentSettings ?? (await getOrderingSettings());

  // Public takeaway from a table QR also requires an open table. Only dine-in
  // orders keep the table association when the order is saved.
  const table =
    input.orderType === "DINE_IN" || (publicOrder && input.tableId)
      ? await validateTable(settings, input.tableId)
      : null;
  if (publicOrder && !table && !isAutoScheduleOpen(settings) && !env.DEMO_MODE) {
    throw new ApiError(400, "The shop is currently closed for online ordering.", [], {
      code: "SHOP_CLOSED",
    });
  }

  const validatedItems = await validateOrderItems(input.items, legacyRetry);

  // Normalize delivery fee
  const normalizedDeliveryFee =
    input.orderType === "DELIVERY"
      ? normalizeNumber(
          publicOrder
            ? settings.defaultDeliveryFee
            : (input.deliveryFee ?? settings.defaultDeliveryFee),
        )
      : 0;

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
