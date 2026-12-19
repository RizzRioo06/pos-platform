/**
 * Order Service
 *
 * Core orchestration service for order operations.
 * Handles order creation, retrieval, and status management.
 */

import crypto from "crypto";
import { Prisma } from "@prisma/client";
import type { OrderStatus, PaymentStatus } from "@prisma/client";
import { env } from "../config/env";
import { demoPrintPayload } from "../demo/presentation";
import { prisma } from "../config/prisma";
import {
  createScreenTicket,
  kitchenMode,
  lockKitchenRouting,
  syncKitchenCancellation,
} from "./kitchen.service";
import { ApiError } from "../utils/errors";

import {
  validateCreateOrder,
  type CreateOrderValidationInput,
  type ValidatedCreateOrder,
} from "./orderValidation.service";
import type { AddOrderItemInput } from "../validators/order.validator";

import {
  calculateOrderItemTotal,
  calculateSubtotal,
  calculateGrandTotal,
  type CalculationOrderItem,
  type CalculationAddOn,
  type CalculationModifier,
} from "./orderCalculation.service";

import { generateOrderNumber } from "./orderNumber.service";

// ============================================================================
// Type Definitions
// ============================================================================

interface CalculatedLine {
  validatedItem: any;
  quantity: number;
  unitPrice: number;
  addOnTotal: number;
  modifierTotal: number;
  boxFeeTotal: number;
  lineTotal: number;
  customerNote?: string | undefined;
}

type StockConflictAction = "REDUCE_QUANTITY" | "REMOVE_ITEM";

interface StockConflict {
  menuItemId: string;
  name: string;
  requestedQuantity: number;
  availableQuantity: number;
  action: StockConflictAction;
}

interface LatestStockItem {
  id: string;
  nameEn: string;
  stock: number | null;
}

interface OrderIdempotencyInput {
  key: string;
  requestHash: string;
}

export interface CreateOrderResult {
  order: any;
  created: boolean;
}

const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = canonicalize((value as Record<string, unknown>)[key]);
        return result;
      }, {});
  }
  return value;
};

const getRequestHash = (value: unknown) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalize(value)))
    .digest("hex");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const IDEMPOTENCY_COMPLETION_WAIT_ATTEMPTS = 10;
const IDEMPOTENCY_COMPLETION_WAIT_MS = 50;

const isUniqueConstraintFor = (error: unknown, field: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002" &&
  Array.isArray(error.meta?.target) &&
  error.meta.target.some(
    (target) => typeof target === "string" && target.replace(/"/g, "") === field,
  );

const getKitchenIdempotencyKey = (orderId: string, printerId: string) =>
  `order:${orderId}:printer:${printerId}:type:KITCHEN:version:1`;

const serializeOrderPayload = (order: any) => JSON.parse(JSON.stringify(demoPrintPayload(order)));

const createKitchenPrintJobRecord = async (tx: any, order: any) => {
  if ((await kitchenMode(tx)) === "SCREEN")
    return createScreenTicket(
      tx,
      order,
      getKitchenIdempotencyKey(order.id, env.KITCHEN_PRINTER_ID),
    );
  const printerId = env.KITCHEN_PRINTER_ID;
  const branchId = env.PRINT_BRANCH_ID;
  const idempotencyKey = getKitchenIdempotencyKey(order.id, printerId);

  return tx.printJob.upsert({
    where: { idempotencyKey },
    update: {},
    create: {
      orderId: order.id,
      printerId,
      branchId,
      printType: "KITCHEN",
      status: "QUEUED",
      priority: 0,
      maxAttempts: env.PRINT_JOB_MAX_ATTEMPTS,
      idempotencyKey,
      queuedAt: new Date(),
      payload: serializeOrderPayload(order) as Prisma.InputJsonValue,
    },
  });
};

const createKitchenPrintJobForOrderItemsRecord = async (
  tx: any,
  order: any,
  orderItemIds: string[],
) => {
  const printerId = env.KITCHEN_PRINTER_ID;
  const branchId = env.PRINT_BRANCH_ID;
  const printableItems = (order?.items ?? []).filter(
    (item: { id?: string; status?: string }) =>
      Boolean(item?.id) && orderItemIds.includes(item.id!) && item.status !== "CANCELLED",
  );

  if (printableItems.length === 0) {
    return null;
  }

  const payload = {
    ...order,
    items: printableItems,
  };

  const lastItemId = printableItems[printableItems.length - 1]?.id ?? "supplemental";
  if ((await kitchenMode(tx)) === "SCREEN")
    return createScreenTicket(tx, payload, `screen:order:${order.id}:item:${lastItemId}`);
  return tx.printJob.create({
    data: {
      orderId: order.id,
      printerId,
      branchId,
      printType: "KITCHEN",
      status: "QUEUED",
      priority: 0,
      maxAttempts: env.PRINT_JOB_MAX_ATTEMPTS,
      idempotencyKey: `order:${order.id}:printer:${printerId}:type:KITCHEN:item:${lastItemId}`,
      queuedAt: new Date(),
      payload: serializeOrderPayload(payload) as Prisma.InputJsonValue,
    },
  });
};

function sumActiveSubtotal(
  items: Array<{ status?: string; lineTotal: Prisma.Decimal | number }>,
): number {
  return items.reduce(
    (sum, item) => (item.status === "CANCELLED" ? sum : sum + Number(item.lineTotal)),
    0,
  );
}

async function updateOrderTotals(tx: any, orderId: string, deliveryFee: Prisma.Decimal | number) {
  const updatedItems = await tx.orderItem.findMany({
    where: { orderId },
    select: { status: true, lineTotal: true },
  });
  const activeSubtotal = sumActiveSubtotal(updatedItems);
  const nextGrandTotal = activeSubtotal + Number(deliveryFee ?? 0);

  await tx.order.update({
    where: { id: orderId },
    data: {
      subtotal: new Prisma.Decimal(activeSubtotal.toString()),
      grandTotal: new Prisma.Decimal(nextGrandTotal.toString()),
    },
  });
}

async function rebalanceDeliverySessionFee(
  tx: any,
  deliverySessionId: string,
  options?: {
    preferredOrderId?: string | null;
    preferredFee?: number | null;
  },
) {
  const sessionOrders = await tx.order.findMany({
    where: {
      orderType: "DELIVERY",
      deliverySessionId,
      status: { not: "CANCELLED" },
      paymentStatus: { not: "PAID" },
    },
    select: {
      id: true,
      subtotal: true,
      deliveryFee: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  if (sessionOrders.length === 0) {
    return;
  }

  const currentCarrier =
    sessionOrders.find(
      (entry: { deliveryFee: Prisma.Decimal | number }) => Number(entry.deliveryFee) > 0,
    ) ?? null;
  const preferredOrder =
    options?.preferredOrderId != null
      ? (sessionOrders.find((entry: { id: string }) => entry.id === options.preferredOrderId) ??
        null)
      : null;
  const carrier = preferredOrder ?? currentCarrier ?? sessionOrders[0];
  const sessionFee =
    options?.preferredFee != null
      ? Math.max(0, Number(options.preferredFee) || 0)
      : Number(currentCarrier?.deliveryFee ?? 0);

  for (const sessionOrder of sessionOrders) {
    const nextDeliveryFee = sessionOrder.id === carrier.id ? sessionFee : 0;
    const nextGrandTotal = Number(sessionOrder.subtotal) + nextDeliveryFee;

    await tx.order.update({
      where: { id: sessionOrder.id },
      data: {
        deliveryFee: new Prisma.Decimal(nextDeliveryFee.toString()),
        grandTotal: new Prisma.Decimal(nextGrandTotal.toString()),
      },
    });
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Normalizes order fields based on order type.
 */
function normalizeOrderFields(validated: ValidatedCreateOrder) {
  const base = {
    orderType: validated.orderType,
    customerName: validated.customerName || null,
    orderNote: validated.orderNote || null,
    tableId: validated.tableId || null,
    tableNumber: validated.tableNumber || null,
    deliveryAddress: validated.deliveryAddress || null,
    deliverySessionId: validated.deliverySessionId || null,
    deliverySessionCode: validated.deliverySessionCode || null,
    deliveryFee: validated.deliveryFee || 0,
  };

  switch (validated.orderType) {
    case "DINE_IN":
      return {
        ...base,
        customerName: null,
        deliveryAddress: null,
        deliverySessionId: null,
        deliverySessionCode: null,
        deliveryFee: 0,
      };

    case "TAKEAWAY":
      return {
        ...base,
        tableId: null,
        tableNumber: null,
        deliveryAddress: null,
        deliverySessionId: null,
        deliverySessionCode: null,
        deliveryFee: 0,
      };

    case "DELIVERY":
      return {
        ...base,
        tableId: null,
        tableNumber: null,
      };

    default:
      throw new ApiError(400, "Invalid order type");
  }
}

/**
 * Builds calculated lines for all order items.
 */
function buildCalculatedLines(validated: ValidatedCreateOrder): CalculatedLine[] {
  const lines: CalculatedLine[] = [];
  const includeBoxFee = validated.orderType === "TAKEAWAY" || validated.orderType === "DELIVERY";

  for (const validatedItem of validated.items) {
    const menuItem = validatedItem.menuItem;
    const quantity = validatedItem.input.quantity;

    // Convert Prisma Decimal to number
    const unitPrice = Number(menuItem.price);

    // Calculate add-on total
    const addOnsForCalculation: CalculationAddOn[] = validatedItem.addOns.map((ao) => ({
      price: Number(ao.price),
    }));
    const addOnTotal = validatedItem.addOns.reduce((sum, ao) => sum + Number(ao.price), 0);

    // Calculate modifier total
    const modifiersForCalculation: CalculationModifier[] = validatedItem.modifierOptions.map(
      (mo) => ({
        additionalPrice: mo.extraPrice ? Number(mo.extraPrice) : null,
      }),
    );
    const modifierTotal = validatedItem.modifierOptions.reduce(
      (sum, mo) => sum + (mo.extraPrice ? Number(mo.extraPrice) : 0),
      0,
    );
    const boxFeeTotal = includeBoxFee && menuItem.boxFeeEnabled ? Number(menuItem.boxFee ?? 0) : 0;

    // Calculate line total
    const lineTotal = calculateOrderItemTotal({
      basePrice: unitPrice,
      quantity,
      addOns: addOnsForCalculation,
      modifiers: modifiersForCalculation,
      boxFee: boxFeeTotal,
    });

    lines.push({
      validatedItem,
      quantity,
      unitPrice,
      addOnTotal,
      modifierTotal,
      boxFeeTotal,
      lineTotal,
      customerNote: validatedItem.input.customerNote,
    });
  }

  return lines;
}

/**
 * Checks if an error is a unique constraint violation on orderNumber.
 */
function isOrderNumberUniqueConstraintError(error: unknown): boolean {
  return isUniqueConstraintFor(error, "orderNumber");
}

function throwStockConflicts(stockConflicts: StockConflict[]): never {
  throw new ApiError(409, "Some cart items need to be updated before checkout.", [], {
    code: "STOCK_CONFLICT",
    details: { stockConflicts },
  });
}

async function throwStockConflictError(
  tx: any,
  menuItemId: string,
  requestedQuantity: number,
): Promise<never> {
  const latest = await tx.menuItem.findUnique({
    where: { id: menuItemId },
    select: {
      nameEn: true,
      stock: true,
    },
  });

  const availableQuantity = Math.max(0, latest?.stock ?? 0);
  const stockConflict: StockConflict = {
    menuItemId,
    name: latest?.nameEn ?? "Item",
    requestedQuantity,
    availableQuantity,
    action: availableQuantity > 0 ? "REDUCE_QUANTITY" : "REMOVE_ITEM",
  };

  throwStockConflicts([stockConflict]);
}

async function assertTrackedStockAvailable(
  tx: any,
  calculatedLines: CalculatedLine[],
): Promise<void> {
  const requestedByMenuItem = new Map<string, { name: string; requestedQuantity: number }>();

  for (const line of calculatedLines) {
    const menuItem = line.validatedItem.menuItem;
    if (!menuItem.hasStockTracking || menuItem.stock == null) {
      continue;
    }

    const existing = requestedByMenuItem.get(menuItem.id);
    requestedByMenuItem.set(menuItem.id, {
      name: menuItem.nameEn,
      requestedQuantity: (existing?.requestedQuantity ?? 0) + line.quantity,
    });
  }

  if (requestedByMenuItem.size === 0) {
    return;
  }

  const menuItems: LatestStockItem[] = await tx.menuItem.findMany({
    where: {
      id: { in: [...requestedByMenuItem.keys()] },
      hasStockTracking: true,
    },
    select: {
      id: true,
      nameEn: true,
      stock: true,
    },
  });

  const stockByMenuItem = new Map<string, LatestStockItem>(
    menuItems.map((item) => [item.id, item]),
  );
  const stockConflicts: StockConflict[] = [];

  for (const [menuItemId, request] of requestedByMenuItem.entries()) {
    const latest = stockByMenuItem.get(menuItemId);
    const availableQuantity = Math.max(0, latest?.stock ?? 0);
    if (availableQuantity < request.requestedQuantity) {
      stockConflicts.push({
        menuItemId,
        name: latest?.nameEn ?? request.name,
        requestedQuantity: request.requestedQuantity,
        availableQuantity,
        action: availableQuantity > 0 ? "REDUCE_QUANTITY" : "REMOVE_ITEM",
      });
    }
  }

  if (stockConflicts.length > 0) {
    throwStockConflicts(stockConflicts);
  }
}

/**
 * Creates order and all related records in a single transaction.
 */
async function createOrderInTransaction(
  normalized: ReturnType<typeof normalizeOrderFields>,
  calculatedLines: CalculatedLine[],
  idempotency?: OrderIdempotencyInput,
): Promise<any> {
  // Calculate subtotal and grand total
  const subtotalValue = calculatedLines.reduce((sum, line) => sum + line.lineTotal, 0);
  const calculationItems = calculatedLines.map((line) => ({
    basePrice: line.unitPrice,
    quantity: line.quantity,
    addOns: line.validatedItem.addOns.map((ao: any) => ({ price: Number(ao.price) })),
    modifiers: line.validatedItem.modifierOptions.map((mo: any) => ({
      additionalPrice: mo.extraPrice ? Number(mo.extraPrice) : null,
    })),
    boxFee: line.boxFeeTotal,
  }));

  // Create order and items in transaction
  return prisma.$transaction(async (tx: any) => {
    await lockKitchenRouting(tx);
    // Allocation stays locked until this order and its kitchen job commit.
    // Independent customer intents are never deduplicated by table or content.
    const orderNumber = await generateOrderNumber(tx);
    if (idempotency) {
      await tx.orderIdempotencyKey.create({
        data: {
          key: idempotency.key,
          requestHash: idempotency.requestHash,
          status: "IN_PROGRESS",
        },
      });
    }

    await assertTrackedStockAvailable(tx, calculatedLines);

    let appliedDeliveryFee = normalized.deliveryFee;
    if (normalized.orderType === "DELIVERY" && normalized.deliverySessionId) {
      const existingSessionFeeOrder = await tx.order.findFirst({
        where: {
          orderType: "DELIVERY",
          deliverySessionId: normalized.deliverySessionId,
          status: { not: "CANCELLED" },
          paymentStatus: { not: "PAID" },
          deliveryFee: { gt: 0 },
        },
        select: { id: true },
      });

      if (existingSessionFeeOrder) {
        appliedDeliveryFee = 0;
      }
    }

    const grandTotalValue = calculateGrandTotal(calculationItems, appliedDeliveryFee);

    // 1. Create Order
    const order = await tx.order.create({
      data: {
        orderNumber,
        orderType: normalized.orderType as any,
        status: "OPEN",
        paymentStatus: "UNPAID",
        customerName: normalized.customerName,
        orderNote: normalized.orderNote,
        tableId: normalized.tableId,
        tableNumber: normalized.tableNumber,
        deliveryAddress: normalized.deliveryAddress,
        deliverySessionId: normalized.deliverySessionId,
        deliverySessionCode: normalized.deliverySessionCode,
        deliveryFee: new Prisma.Decimal(appliedDeliveryFee),
        subtotal: new Prisma.Decimal(subtotalValue.toString()),
        grandTotal: new Prisma.Decimal(grandTotalValue.toString()),
      },
    });

    // 2. Create OrderItems with add-ons and modifiers
    for (const line of calculatedLines) {
      const orderItem = await tx.orderItem.create({
        data: {
          orderId: order.id,
          menuItemId: line.validatedItem.menuItem.id,
          quantity: line.quantity,
          unitPrice: new Prisma.Decimal(line.unitPrice.toString()),
          addOnTotal: new Prisma.Decimal(line.addOnTotal.toString()),
          modifierTotal: new Prisma.Decimal(line.modifierTotal.toString()),
          boxFeeTotal: new Prisma.Decimal(line.boxFeeTotal.toString()),
          lineTotal: new Prisma.Decimal(line.lineTotal.toString()),
          customerNote: line.customerNote || null,
        },
      });

      // 3. Create OrderItemAddOns
      if (line.validatedItem.addOns.length > 0) {
        await tx.orderItemAddOn.createMany({
          data: line.validatedItem.addOns.map((addOn: any) => ({
            orderItemId: orderItem.id,
            addOnId: addOn.id,
            price: new Prisma.Decimal(Number(addOn.price).toString()),
          })),
        });
      }

      // 4. Create OrderItemModifiers
      if (line.validatedItem.modifierOptions.length > 0) {
        await tx.orderItemModifier.createMany({
          data: line.validatedItem.modifierOptions.map((modifierOption: any) => ({
            orderItemId: orderItem.id,
            modifierOptionId: modifierOption.id,
            extraPrice: new Prisma.Decimal(
              (modifierOption.extraPrice ? Number(modifierOption.extraPrice) : 0).toString(),
            ),
          })),
        });
      }

      // 5. Decrement stock if menu item has stock tracking
      const menuItem = line.validatedItem.menuItem;
      if (menuItem.hasStockTracking && menuItem.stock != null) {
        const updated = await tx.menuItem.updateMany({
          where: {
            id: menuItem.id,
            stock: { gte: line.quantity },
          },
          data: {
            stock: { decrement: line.quantity },
          },
        });

        if (updated.count !== 1) {
          await throwStockConflictError(tx, menuItem.id, line.quantity);
        }

        const remaining = await tx.menuItem.findUnique({
          where: { id: menuItem.id },
          select: { stock: true },
        });

        if ((remaining?.stock ?? 0) <= 0) {
          await tx.menuItem.update({
            where: { id: menuItem.id },
            data: { isAvailable: false },
          });
        }
      }
    }

    const fullOrder = await tx.order.findUnique({
      where: { id: order.id },
      include: orderInclude,
    });

    await createKitchenPrintJobRecord(tx, fullOrder);

    if (idempotency) {
      await tx.orderIdempotencyKey.update({
        where: { key: idempotency.key },
        data: {
          status: "COMPLETED",
          orderId: order.id,
        },
      });
    }

    return fullOrder;
  });
}

/**
 * Creates order with retry logic for orderNumber collisions.
 */
async function createOrderWithRetry(
  normalized: ReturnType<typeof normalizeOrderFields>,
  calculatedLines: CalculatedLine[],
  idempotency?: OrderIdempotencyInput,
): Promise<any> {
  const MAX_ATTEMPTS = 3;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await createOrderInTransaction(normalized, calculatedLines, idempotency);
    } catch (error) {
      if (isOrderNumberUniqueConstraintError(error)) {
        if (attempt === MAX_ATTEMPTS) {
          throw new Error("Unable to generate a unique order number");
        }
        // Retry
        continue;
      }
      // Re-throw other errors
      throw error;
    }
  }

  throw new Error("Unable to generate a unique order number");
}

/**
 * Fetches order with full nested relations.
 */
export const orderInclude = {
  table: true,
  items: {
    include: {
      menuItem: {
        include: {
          category: true,
        },
      },
      addOns: {
        include: {
          addOn: true,
        },
      },
      modifiers: {
        include: {
          modifierOption: {
            include: {
              modifierGroup: true,
            },
          },
        },
      },
    },
  },
};

// ============================================================================
// Exported Functions
// ============================================================================

const resolveExistingIdempotentOrder = async (
  key: string,
  requestHash: string,
): Promise<CreateOrderResult> => {
  let record = await prisma.orderIdempotencyKey.findUnique({ where: { key } });
  if (!record) {
    throw new ApiError(409, "Idempotency key is not ready. Please retry.", [], {
      code: "IDEMPOTENCY_IN_PROGRESS",
    });
  }

  if (record.requestHash !== requestHash) {
    throw new ApiError(409, "Idempotency key was already used for a different order request", [], {
      code: "IDEMPOTENCY_PAYLOAD_MISMATCH",
    });
  }

  for (
    let attempt = 0;
    record.status !== "COMPLETED" && attempt < IDEMPOTENCY_COMPLETION_WAIT_ATTEMPTS;
    attempt++
  ) {
    await sleep(IDEMPOTENCY_COMPLETION_WAIT_MS);
    const latest = await prisma.orderIdempotencyKey.findUnique({ where: { key } });
    if (!latest) {
      break;
    }
    record = latest;
  }

  if (record.status !== "COMPLETED" || !record.orderId) {
    throw new ApiError(409, "Order request is already being processed. Please retry.", [], {
      code: "IDEMPOTENCY_IN_PROGRESS",
    });
  }

  const order = await prisma.order.findUnique({
    where: { id: record.orderId },
    include: orderInclude,
  });
  if (!order) {
    throw new ApiError(409, "Idempotent order result is unavailable. Please contact staff.", [], {
      code: "IDEMPOTENCY_RESULT_MISSING",
    });
  }

  return { order, created: false };
};

const deleteStaleInProgressIdempotencyKey = async (idempotency: OrderIdempotencyInput) => {
  const staleBefore = new Date(
    Date.now() - env.ORDER_IDEMPOTENCY_IN_PROGRESS_TIMEOUT_SECONDS * 1000,
  );

  const result = await prisma.orderIdempotencyKey.deleteMany({
    where: {
      key: idempotency.key,
      requestHash: idempotency.requestHash,
      status: "IN_PROGRESS",
      orderId: null,
      updatedAt: { lt: staleBefore },
    },
  });

  return result.count > 0;
};

/**
 * Creates a new order.
 *
 * Workflow:
 * 1. Validate input
 * 2. Normalize fields based on order type
 * 3. Calculate line totals
 * 4. Calculate subtotal and grand total
 * 5. Generate order number
 * 6. Create all records in transaction
 * 7. Retry on orderNumber collision (up to 3 attempts)
 * 8. Return created order with nested relations
 */
export async function createOrder(
  input: any,
  options: { idempotencyKey?: string | null; publicOrder?: boolean } = {},
): Promise<CreateOrderResult> {
  const idempotencyKey = options.idempotencyKey?.trim();
  // New intents bind the exact parsed request, rather than today's mutable menu
  // enrichment. Resolve accepted retries before stock/table/menu validation.
  // Legacy hashes continue through their existing validation path unchanged.
  const rawRequestHash = `request-v2:${getRequestHash(input)}`;
  const resolveAcceptedRequest = async () => {
    if (!idempotencyKey) return null;
    const record = await prisma.orderIdempotencyKey.findUnique({ where: { key: idempotencyKey } });
    if (!record?.requestHash.startsWith("request-v2:")) return null;
    return resolveExistingIdempotentOrder(idempotencyKey, rawRequestHash);
  };
  const accepted = await resolveAcceptedRequest();
  if (accepted) return accepted;
  let validated;
  try {
    validated = await validateCreateOrder(input, options.publicOrder);
  } catch (error) {
    // Another request with this same key may have committed during validation.
    const concurrent = await resolveAcceptedRequest();
    if (concurrent) return concurrent;
    throw error;
  }

  // 2. Normalize fields based on order type
  const normalized = normalizeOrderFields(validated);

  // 3. Build calculated lines
  const calculatedLines = buildCalculatedLines(validated);

  const existingKey = idempotencyKey
    ? await prisma.orderIdempotencyKey.findUnique({ where: { key: idempotencyKey } })
    : null;
  const requestHash =
    existingKey && !existingKey.requestHash.startsWith("request-v2:")
      ? getRequestHash(validated)
      : rawRequestHash;
  const idempotency = idempotencyKey ? { key: idempotencyKey, requestHash } : undefined;

  if (idempotency) {
    await deleteStaleInProgressIdempotencyKey(idempotency);
  }

  try {
    const order = await createOrderWithRetry(normalized, calculatedLines, idempotency);
    return { order, created: true };
  } catch (error) {
    if (idempotency && isUniqueConstraintFor(error, "key")) {
      try {
        return await resolveExistingIdempotentOrder(idempotency.key, idempotency.requestHash);
      } catch (existingError) {
        if (
          existingError instanceof ApiError &&
          existingError.statusCode === 409 &&
          existingError.code === "IDEMPOTENCY_IN_PROGRESS" &&
          (await deleteStaleInProgressIdempotencyKey(idempotency))
        ) {
          const order = await createOrderWithRetry(normalized, calculatedLines, idempotency);
          return { order, created: true };
        }
        throw existingError;
      }
    }
    throw error;
  }
}

const DEFAULT_ORDER_LIST_LIMIT = 60;
const MAX_ORDER_LIST_LIMIT = 1000;

/**
 * Lists orders with optional filters and a defensive result cap.
 */
export async function listOrders(filters?: {
  orderType?: string;
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
}): Promise<any[]> {
  const where: any = {};
  const limit = Math.min(
    Math.max(filters?.limit ?? DEFAULT_ORDER_LIST_LIMIT, 1),
    MAX_ORDER_LIST_LIMIT,
  );

  if (filters?.orderType) {
    where.orderType = filters.orderType;
  }

  if (filters?.status) {
    where.status = filters.status;
  }

  if (filters?.paymentStatus) {
    where.paymentStatus = filters.paymentStatus;
  }

  if (filters?.startDate || filters?.endDate) {
    where.createdAt = {};
    if (filters.startDate) {
      where.createdAt.gte = filters.startDate;
    }
    if (filters.endDate) {
      where.createdAt.lte = filters.endDate;
    }
  }

  return prisma.order.findMany({
    where,
    include: orderInclude,
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

/**
 * Lists active dine-in orders for a specific table.
 * Used by the public customer table flow.
 */
export async function listActiveTableOrders(tableId: string): Promise<any[]> {
  if (!tableId) {
    return [];
  }

  return prisma.order.findMany({
    where: {
      tableId,
      orderType: "DINE_IN",
      status: { not: "CANCELLED" },
      paymentStatus: { not: "PAID" },
    },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Lists public status for customer-submitted orders.
 * Used by customer clients to detect cancelled or removed takeaway/delivery orders.
 */
export async function listPublicOrdersByIds(ids: string[]): Promise<any[]> {
  const uniqueIds = [...new Set(ids)].slice(0, 50);
  if (uniqueIds.length === 0) {
    return [];
  }

  return prisma.order.findMany({
    where: {
      id: { in: uniqueIds },
    },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      items: {
        select: {
          id: true,
          status: true,
          manualName: true,
          menuItem: {
            select: {
              nameEn: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Gets a single order by ID.
 */
export async function getOrderById(id: string): Promise<any> {
  const order = await prisma.order.findUnique({
    where: { id },
    include: orderInclude,
  });

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  return order;
}

/**
 * Updates order status.
 */
export async function updateOrderStatus(id: string, status: OrderStatus): Promise<any> {
  if (status === "CANCELLED") {
    return cancelOrder(id);
  }

  const order = await prisma.order.findUnique({
    where: { id },
  });

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  return prisma.order.update({
    where: { id },
    data: { status },
    include: orderInclude,
  });
}

/**
 * Updates the delivery fee for a delivery order and recalculates grand total.
 */
export async function updateOrderDeliveryFee(id: string, deliveryFee: number): Promise<any> {
  const existing = await prisma.order.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new ApiError(404, "Order not found");
  }

  if (existing.orderType !== "DELIVERY") {
    throw new ApiError(400, "Delivery fee can only be updated for delivery orders");
  }

  if (existing.status === "CANCELLED") {
    throw new ApiError(400, "Cannot update a cancelled order");
  }

  if (existing.paymentStatus === "PAID") {
    throw new ApiError(400, "Cannot update delivery fee for a paid order");
  }

  const normalizedDeliveryFee = Number.isFinite(deliveryFee) && deliveryFee >= 0 ? deliveryFee : 0;

  return prisma.$transaction(async (tx: any) => {
    if (existing.deliverySessionId) {
      await rebalanceDeliverySessionFee(tx, existing.deliverySessionId, {
        preferredOrderId: existing.id,
        preferredFee: normalizedDeliveryFee,
      });
    } else {
      const grandTotal = Number(existing.subtotal) + normalizedDeliveryFee;
      await tx.order.update({
        where: { id },
        data: {
          deliveryFee: new Prisma.Decimal(normalizedDeliveryFee.toString()),
          grandTotal: new Prisma.Decimal(grandTotal.toString()),
        },
      });
    }

    return tx.order.findUnique({
      where: { id },
      include: orderInclude,
    });
  });
}

/**
 * Adds one menu item or manual charge to an unpaid order and recalculates totals.
 */
export async function addOrderItem(id: string, input: AddOrderItemInput): Promise<any> {
  return prisma.$transaction(async (tx: any) => {
    await lockKitchenRouting(tx);
    const order = await tx.order.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        orderType: true,
        deliveryFee: true,
      },
    });

    if (!order) {
      throw new ApiError(404, "Order not found");
    }

    if (order.status === "CANCELLED") {
      throw new ApiError(400, "Cannot add items to a cancelled order");
    }

    if (order.paymentStatus === "PAID") {
      throw new ApiError(
        400,
        "This order is already paid. Reopen or create a new order before adding paid items.",
      );
    }

    if (input.type === "CUSTOM") {
      const unitPrice = Number(input.unitPrice);
      const lineTotal = unitPrice * input.quantity;

      const createdItem = await tx.orderItem.create({
        data: {
          orderId: id,
          menuItemId: null,
          manualName: input.name.trim(),
          manualReason: input.reason?.trim() || null,
          manualPrintToKitchen: Boolean(input.printToKitchen),
          quantity: input.quantity,
          unitPrice: new Prisma.Decimal(unitPrice.toString()),
          addOnTotal: new Prisma.Decimal(0),
          modifierTotal: new Prisma.Decimal(0),
          boxFeeTotal: new Prisma.Decimal(0),
          lineTotal: new Prisma.Decimal(lineTotal.toString()),
          customerNote: input.reason?.trim() || null,
        },
      });

      await updateOrderTotals(tx, id, order.deliveryFee);

      const fullOrder = await tx.order.findUnique({
        where: { id },
        include: orderInclude,
      });

      if (input.printToKitchen) {
        await createKitchenPrintJobForOrderItemsRecord(tx, fullOrder, [createdItem.id]);
      }

      return fullOrder;
    }

    const menuItem = await tx.menuItem.findUnique({
      where: { id: input.menuItemId },
    });

    if (!menuItem) {
      throw new ApiError(400, "Menu item not found");
    }

    if (!menuItem.isActive) {
      throw new ApiError(400, "Menu item is not active");
    }

    if (!menuItem.isAvailable) {
      throw new ApiError(400, "Menu item is not available");
    }

    if (menuItem.hasStockTracking && menuItem.stock != null && menuItem.stock < input.quantity) {
      await throwStockConflictError(tx, menuItem.id, input.quantity);
    }

    const unitPrice = Number(menuItem.price);
    const boxFeeTotal =
      (order.orderType === "TAKEAWAY" || order.orderType === "DELIVERY") && menuItem.boxFeeEnabled
        ? Number(menuItem.boxFee ?? 0)
        : 0;
    const lineTotal = (unitPrice + boxFeeTotal) * input.quantity;

    const createdItem = await tx.orderItem.create({
      data: {
        orderId: id,
        menuItemId: menuItem.id,
        quantity: input.quantity,
        unitPrice: new Prisma.Decimal(unitPrice.toString()),
        addOnTotal: new Prisma.Decimal(0),
        modifierTotal: new Prisma.Decimal(0),
        boxFeeTotal: new Prisma.Decimal(boxFeeTotal.toString()),
        lineTotal: new Prisma.Decimal(lineTotal.toString()),
        customerNote: input.customerNote?.trim() || null,
      },
    });

    if (menuItem.hasStockTracking && menuItem.stock != null) {
      const updated = await tx.menuItem.updateMany({
        where: {
          id: menuItem.id,
          stock: { gte: input.quantity },
        },
        data: {
          stock: { decrement: input.quantity },
        },
      });

      if (updated.count !== 1) {
        await throwStockConflictError(tx, menuItem.id, input.quantity);
      }

      const remaining = await tx.menuItem.findUnique({
        where: { id: menuItem.id },
        select: { stock: true },
      });

      if ((remaining?.stock ?? 0) <= 0) {
        await tx.menuItem.update({
          where: { id: menuItem.id },
          data: { isAvailable: false },
        });
      }
    }

    await updateOrderTotals(tx, id, order.deliveryFee);

    const fullOrder = await tx.order.findUnique({
      where: { id },
      include: orderInclude,
    });

    await createKitchenPrintJobForOrderItemsRecord(tx, fullOrder, [createdItem.id]);

    return fullOrder;
  });
}

/**
 * Cancels selected order items without cancelling the whole order unless no active items remain.
 */
export async function cancelOrderItems(id: string, orderItemIds: string[]): Promise<any> {
  const uniqueItemIds = [...new Set(orderItemIds)];
  if (uniqueItemIds.length === 0) {
    throw new ApiError(400, "Select at least one order item to cancel");
  }

  return prisma.$transaction(async (tx: any) => {
    await lockKitchenRouting(tx);
    const order = await tx.order.findUnique({
      where: { id },
      include: {
        items: {
          select: {
            id: true,
            menuItemId: true,
            quantity: true,
            status: true,
            lineTotal: true,
          },
        },
      },
    });

    if (!order) {
      throw new ApiError(404, "Order not found");
    }

    if (order.status === "CANCELLED") {
      throw new ApiError(400, "Order is already cancelled");
    }

    if (order.paymentStatus === "PAID") {
      throw new ApiError(400, "Cancel paid order items through refund/adjustment flow");
    }

    const orderItemIdSet = new Set(order.items.map((item: { id: string }) => item.id));
    const invalidItemIds = uniqueItemIds.filter((itemId) => !orderItemIdSet.has(itemId));
    if (invalidItemIds.length > 0) {
      throw new ApiError(400, "One or more order items do not belong to this order");
    }

    const itemsToCancel = order.items.filter(
      (item: { id: string; status: string }) =>
        uniqueItemIds.includes(item.id) && item.status !== "CANCELLED",
    );

    if (itemsToCancel.length === 0) {
      return tx.order.findUnique({
        where: { id },
        include: orderInclude,
      });
    }

    await tx.orderItem.updateMany({
      where: {
        orderId: id,
        id: { in: itemsToCancel.map((item: { id: string }) => item.id) },
        status: "ACTIVE",
      },
      data: { status: "CANCELLED" },
    });

    await syncKitchenCancellation(tx, id);

    const quantityByMenuItem = new Map<string, number>();
    for (const item of itemsToCancel) {
      if (!item.menuItemId) {
        continue;
      }
      quantityByMenuItem.set(
        item.menuItemId,
        (quantityByMenuItem.get(item.menuItemId) ?? 0) + item.quantity,
      );
    }

    for (const [menuItemId, quantity] of quantityByMenuItem.entries()) {
      await tx.menuItem.updateMany({
        where: {
          id: menuItemId,
          hasStockTracking: true,
          stock: { not: null },
        },
        data: {
          stock: { increment: quantity },
          isAvailable: true,
        },
      });
    }

    const updatedItems = await tx.orderItem.findMany({
      where: { orderId: id },
      select: { status: true, lineTotal: true },
    });
    const activeSubtotal = sumActiveSubtotal(updatedItems);
    const hasActiveItems = updatedItems.some(
      (item: { status: string }) => item.status !== "CANCELLED",
    );
    const nextStatus = hasActiveItems ? order.status : "CANCELLED";
    const nextGrandTotal = hasActiveItems ? activeSubtotal + Number(order.deliveryFee ?? 0) : 0;

    await tx.order.update({
      where: { id },
      data: {
        status: nextStatus,
        subtotal: new Prisma.Decimal(activeSubtotal.toString()),
        grandTotal: new Prisma.Decimal(nextGrandTotal.toString()),
      },
    });

    if (
      nextStatus === "CANCELLED" &&
      order.deliverySessionId &&
      Number(order.deliveryFee ?? 0) > 0
    ) {
      await rebalanceDeliverySessionFee(tx, order.deliverySessionId, {
        preferredFee: Number(order.deliveryFee ?? 0),
      });
    }

    return tx.order.findUnique({
      where: { id },
      include: orderInclude,
    });
  });
}

/**
 * Cancels an order.
 */
export async function cancelOrder(id: string): Promise<any> {
  const cancelledOrder = await prisma.$transaction(async (tx: any) => {
    await lockKitchenRouting(tx);
    const order = await tx.order.findUnique({
      where: { id },
      include: {
        items: {
          select: {
            id: true,
            menuItemId: true,
            quantity: true,
            status: true,
          },
        },
      },
    });

    if (!order) {
      throw new ApiError(404, "Order not found");
    }

    if (order.status === "CANCELLED") {
      return tx.order.findUnique({
        where: { id },
        include: orderInclude,
      });
    }

    const activeItems = order.items.filter(
      (item: { status: string }) => item.status !== "CANCELLED",
    );

    const statusUpdate = await tx.order.updateMany({
      where: {
        id,
        status: order.status,
      },
      data: { status: "CANCELLED" },
    });

    if (statusUpdate.count !== 1) {
      const latest = await tx.order.findUnique({
        where: { id },
        include: {
          items: {
            select: {
              menuItemId: true,
              quantity: true,
            },
          },
        },
      });

      if (!latest) {
        throw new ApiError(404, "Order not found");
      }

      return tx.order.findUnique({
        where: { id },
        include: orderInclude,
      });
    }

    await tx.orderItem.updateMany({
      where: {
        orderId: id,
        status: "ACTIVE",
      },
      data: { status: "CANCELLED" },
    });

    await syncKitchenCancellation(tx, id);

    const quantityByMenuItem = new Map<string, number>();
    for (const item of activeItems) {
      if (!item.menuItemId) {
        continue;
      }
      quantityByMenuItem.set(
        item.menuItemId,
        (quantityByMenuItem.get(item.menuItemId) ?? 0) + item.quantity,
      );
    }

    for (const [menuItemId, quantity] of quantityByMenuItem.entries()) {
      await tx.menuItem.updateMany({
        where: {
          id: menuItemId,
          hasStockTracking: true,
          stock: { not: null },
        },
        data: {
          stock: { increment: quantity },
          isAvailable: true,
        },
      });
    }

    if (order.deliverySessionId && Number(order.deliveryFee ?? 0) > 0) {
      await rebalanceDeliverySessionFee(tx, order.deliverySessionId, {
        preferredFee: Number(order.deliveryFee ?? 0),
      });
    }

    return tx.order.findUnique({
      where: { id },
      include: orderInclude,
    });
  });

  return cancelledOrder;
}
