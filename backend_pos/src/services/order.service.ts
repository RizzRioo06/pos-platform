import { shopWeekday } from "../utils/shopCalendar";
import { captureCosts, type CostEvent } from "./costSnapshot.service";
import { linkCustomer } from "./customerProfile.service";
import type { CustomerRef } from "../validators/customerProfile.validator";
import {
  assertTrackedStockAvailable,
  restoreTrackedStock,
  createStockConflict,
  throwStockConflicts,
} from "./orderStock";
import { calculateCatalogLine, insertCatalogLine, type CalculatedLine } from "./orderCatalogLine";
/**
 * Order Service
 *
 * Core orchestration service for order operations.
 * Handles order creation, retrieval, and status management.
 */

import { isTableOpen } from "../utils/tableAvailability";
import { shopDayBounds } from "./shopDayBounds";
import { visibleCatalogItems } from "./catalogAvailability";
import { deliveryFeeForSession, getOrderingSettings } from "./orderingDefaults.service";
import { recordAuditEvent } from "./auditLog.service";
import { assertNoCheckout, lockShopOrders } from "./orderLock";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import type { OrderStatus, PaymentStatus } from "@prisma/client";
import { env } from "../config/env";
import { demoPrintPayload } from "../demo/presentation";
import { prisma } from "../config/prisma";
import { createScreenTicket, kitchenMode, syncKitchenCancellation } from "./kitchen.service";
import { ApiError } from "../utils/errors";

import { assertLinkedOptionsAvailable, loadOrderOptions } from "./orderOptions";
import { validateCreateOrder, type ValidatedCreateOrder } from "./orderValidation.service";
import type {
  AddOrderItemInput,
  CreateOrderInput,
  OrderListQuery,
} from "../validators/order.validator";

import { generateOrderNumber } from "./orderNumber.service";

// ============================================================================
// Type Definitions
// ============================================================================

interface OrderIdempotencyInput {
  key: string;
  requestHash: string;
}

type DetailedOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export interface CreateOrderResult {
  order: DetailedOrder;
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

const serializeOrderPayload = (order: object) =>
  JSON.parse(JSON.stringify(demoPrintPayload(order)));

const createKitchenPrintJobRecord = async (tx: Prisma.TransactionClient, order: DetailedOrder) => {
  const kitchenItems = order.items.filter(
    (item: { sendToKitchen?: boolean }) => item.sendToKitchen !== false,
  );
  if (!kitchenItems.length) return null;
  order = { ...order, items: kitchenItems };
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
  tx: Prisma.TransactionClient,
  order: DetailedOrder,
  orderItemIds: string[],
) => {
  const printerId = env.KITCHEN_PRINTER_ID;
  const branchId = env.PRINT_BRANCH_ID;
  const printableItems = (order?.items ?? []).filter(
    (item: { id?: string; status?: string; sendToKitchen?: boolean }) =>
      item.sendToKitchen !== false &&
      Boolean(item?.id) &&
      orderItemIds.includes(item.id!) &&
      item.status !== "CANCELLED",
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

function sumActiveAmounts(
  items: Array<{ status: string; lineTotal: Prisma.Decimal; discountAmount: Prisma.Decimal }>,
  field: "lineTotal" | "discountAmount" = "lineTotal",
): Prisma.Decimal {
  return items.reduce<Prisma.Decimal>(
    (sum, item) => (item.status === "CANCELLED" ? sum : sum.plus(item[field])),
    new Prisma.Decimal(0),
  );
}

async function updateOrderTotals(
  tx: Prisma.TransactionClient,
  orderId: string,
  deliveryFee: Prisma.Decimal | number,
) {
  const updatedItems = await tx.orderItem.findMany({
    where: { orderId },
    select: { status: true, lineTotal: true, discountAmount: true },
  });
  const activeSubtotal = sumActiveAmounts(updatedItems);
  const nextGrandTotal = activeSubtotal.plus(deliveryFee);

  await tx.order.update({
    where: { id: orderId },
    data: {
      subtotal: activeSubtotal,
      discountAmount: sumActiveAmounts(updatedItems, "discountAmount"),
      grandTotal: nextGrandTotal,
    },
  });
}

async function assertGroupAcceptsOrders(
  tx: Prisma.TransactionClient,
  order: { orderType: string; tableId: string | null; deliverySessionId: string | null },
) {
  const group =
    order.orderType === "DINE_IN" && order.tableId
      ? { tableId: order.tableId }
      : order.orderType === "DELIVERY" && order.deliverySessionId
        ? { deliverySessionId: order.deliverySessionId }
        : null;
  if (
    group &&
    (await tx.order.findFirst({
      where: { ...group, splitBillId: { not: null }, paymentStatus: "UNPAID" },
      select: { id: true },
    }))
  )
    throw new ApiError(409, "This bill is being split. Finish the payment before adding orders.");
}

async function rebalanceDeliverySessionFee(
  tx: Prisma.TransactionClient,
  deliverySessionId: string,
  options?: {
    preferredOrderId?: string | null;
    preferredFee?: number | null;
    actorId?: string | undefined;
  },
) {
  const sessionOrders = await tx.order.findMany({
    where: {
      orderType: "DELIVERY",
      deliverySessionId,
      status: { not: "CANCELLED" },
      paymentStatus: "UNPAID",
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
  const carrier = preferredOrder ?? currentCarrier ?? sessionOrders[0]!;
  const sessionFee =
    options?.preferredFee != null
      ? Math.max(0, Number(options.preferredFee) || 0)
      : Number(currentCarrier?.deliveryFee ?? 0);

  for (const sessionOrder of sessionOrders) {
    const nextDeliveryFee = sessionOrder.id === carrier.id ? sessionFee : 0;
    if (!sessionOrder.deliveryFee.equals(nextDeliveryFee)) {
      await changeDeliveryFee(tx, sessionOrder, nextDeliveryFee, options?.actorId);
    }
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Normalizes order fields based on order type.
 */
function normalizeOrderFields(
  validated: ValidatedCreateOrder,
  settingsVersion: number,
  quotedFee?: number,
) {
  const base = {
    settingsVersion,
    quotedFee,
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
 * Checks if an error is a unique constraint violation on orderNumber.
 */
function isOrderNumberUniqueConstraintError(error: unknown): boolean {
  return isUniqueConstraintFor(error, "orderNumber");
}

/**
 * Creates order and all related records in a single transaction.
 */
async function createOrderInTransaction(
  normalized: ReturnType<typeof normalizeOrderFields>,
  calculatedLines: CalculatedLine[],
  idempotency?: OrderIdempotencyInput,
  actorId?: string,
  customerProfile?: CustomerRef,
) {
  const subtotalValue = calculatedLines.reduce(
    (sum, line) => sum.plus(line.lineTotal),
    new Prisma.Decimal(0),
  );

  // Create order and items in transaction
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    // Allocation stays locked until this order and its kitchen job commit.
    // Independent customer intents are never deduplicated by table or content.
    const createdAt = new Date();
    const orderNumber = await generateOrderNumber(tx, createdAt);
    if (idempotency) {
      await tx.orderIdempotencyKey.create({
        data: {
          key: idempotency.key,
          requestHash: idempotency.requestHash,
          status: "IN_PROGRESS",
        },
      });
    }

    // A catalog edit may have committed while options and prices were being validated.
    const catalogDay = shopWeekday();
    const latest = await tx.menuItem.findMany({
      where: {
        id: { in: calculatedLines.map((line) => line.validatedItem.menuItem.id) },
        ...visibleCatalogItems(catalogDay),
      },
      select: {
        id: true,
        price: true,
        stock: true,
        nameEn: true,
        sku: true,
        sendToKitchen: true,
        hasStockTracking: true,
        isActive: true,
        isAvailable: true,
        boxFee: true,
        boxFeeEnabled: true,
      },
    });
    const byId = new Map(latest.map((item) => [item.id, item]));
    const requestedStock = new Map<string, number>();
    for (const {
      quantity,
      validatedItem: { menuItem: item },
    } of calculatedLines) {
      const current = byId.get(item.id);
      if (
        !current?.isActive ||
        !current.price.equals(item.price) ||
        item.sku !== current.sku ||
        current.sendToKitchen !== item.sendToKitchen ||
        current.hasStockTracking !== item.hasStockTracking ||
        !current.boxFee.equals(item.boxFee) ||
        current.boxFeeEnabled !== item.boxFeeEnabled ||
        (!current.isAvailable && !current.hasStockTracking)
      )
        throw new ApiError(409, "Catalog changed. Reload the item before ordering.", [], {
          code: "CATALOG_CHANGED",
        });
      if (item.hasStockTracking && item.stock !== null)
        requestedStock.set(item.id, (requestedStock.get(item.id) ?? 0) + quantity);
    }
    assertTrackedStockAvailable(byId, requestedStock);
    await assertLinkedOptionsAvailable(
      tx,
      calculatedLines.map((line) => line.validatedItem),
      catalogDay,
    );

    // Settings changes share this lock. Never commit a cart validated against a stale schedule.
    const settings = await getOrderingSettings(tx);
    if (settings.version !== normalized.settingsVersion) {
      throw new ApiError(409, "Ordering settings changed. Review your order and try again.", [], {
        code: "ORDERING_CHANGED",
      });
    }
    if (normalized.tableId) {
      const table = await tx.table.findUnique({ where: { id: normalized.tableId } });
      if (!table || table.deliveryLink || !isTableOpen(table, settings))
        throw new ApiError(409, "Table availability changed. Choose an open table.");
    }
    await assertGroupAcceptsOrders(tx, normalized);
    const appliedDeliveryFee =
      normalized.orderType === "DELIVERY"
        ? await deliveryFeeForSession(tx, normalized.deliverySessionId, normalized.deliveryFee)
        : 0;
    if (normalized.quotedFee != null && normalized.quotedFee !== appliedDeliveryFee) {
      throw new ApiError(
        409,
        "Delivery fee changed. Review the new total before placing your order.",
        [],
        { code: "DELIVERY_FEE_CHANGED", details: { deliveryFee: appliedDeliveryFee } },
      );
    }

    const grandTotalValue = subtotalValue.plus(appliedDeliveryFee);

    // 1. Create Order
    const order = await tx.order.create({
      data: {
        orderNumber,
        createdAt,
        automaticKitchen: settings.automaticKitchen,
        orderType: normalized.orderType,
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
        subtotal: subtotalValue,
        grandTotal: grandTotalValue,
      },
    });

    const kitchenCosts: CostEvent[] = [];
    for (const line of calculatedLines) {
      await insertCatalogLine(tx, order, line, kitchenCosts, actorId);
    }
    await captureCosts(tx, kitchenCosts);
    const fullOrder = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: orderInclude,
    });

    if (fullOrder.automaticKitchen) await createKitchenPrintJobRecord(tx, fullOrder);
    await recordAuditEvent(tx, actorId, order.id, { entityType: "Order", action: "CREATED" });

    if (customerProfile) {
      if (!actorId) throw new ApiError(403, "Staff account required.");
      await linkCustomer(tx, order.id, customerProfile, actorId);
    }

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
  actorId?: string,
  customerProfile?: CustomerRef,
) {
  const MAX_ATTEMPTS = 3;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await createOrderInTransaction(
        normalized,
        calculatedLines,
        idempotency,
        actorId,
        customerProfile,
      );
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
      returns: {
        select: {
          id: true,
          quantity: true,
          refund: true,
          replacementSku: true,
          restocked: true,
          createdAt: true,
        },
      },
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
  input: CreateOrderInput,
  options: {
    idempotencyKey?: string | null;
    publicOrder?: boolean;
    customerProfile?: CustomerRef | undefined;
    actorId?: string | undefined;
  } = {},
): Promise<CreateOrderResult> {
  const idempotencyKey = options.idempotencyKey?.trim();
  // New intents bind the exact parsed request, rather than today's mutable menu
  // enrichment. Resolve accepted retries before stock/table/menu validation.
  // Legacy hashes continue through their existing validation path unchanged.
  const request = options.customerProfile
    ? { ...input, customerProfile: options.customerProfile }
    : input;
  const rawRequestHash = `request-v2:${getRequestHash(request)}`;
  const lookupKey = (key: string) =>
    prisma.orderIdempotencyKey.findUnique({
      where: { key },
      select: { requestHash: true },
    });
  const existingKey = idempotencyKey ? await lookupKey(idempotencyKey) : null;
  if (idempotencyKey && existingKey?.requestHash.startsWith("request-v2:"))
    return resolveExistingIdempotentOrder(idempotencyKey, rawRequestHash);
  const legacyRetry = !options.customerProfile && existingKey !== null;
  const settings = await getOrderingSettings();
  let validated;
  try {
    validated = await validateCreateOrder(input, options.publicOrder, settings, legacyRetry);
  } catch (error) {
    // Another request with this same key may have committed during validation.
    if (idempotencyKey) {
      const concurrent = await lookupKey(idempotencyKey);
      if (concurrent?.requestHash.startsWith("request-v2:"))
        return resolveExistingIdempotentOrder(idempotencyKey, rawRequestHash);
    }
    throw error;
  }

  // 2. Normalize fields based on order type
  const normalized = normalizeOrderFields(
    validated,
    settings.version,
    options.publicOrder && validated.orderType === "DELIVERY" ? input.deliveryFee : undefined,
  );

  // 3. Build calculated lines
  const calculatedLines = validated.items.map((item) =>
    calculateCatalogLine(validated.orderType, item),
  );

  const requestHash = legacyRetry ? getRequestHash(validated) : rawRequestHash;
  const idempotency = idempotencyKey ? { key: idempotencyKey, requestHash } : undefined;

  if (idempotency) {
    await deleteStaleInProgressIdempotencyKey(idempotency);
  }

  try {
    const order = await createOrderWithRetry(
      normalized,
      calculatedLines,
      idempotency,
      options.actorId,
      options.customerProfile,
    );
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
          const order = await createOrderWithRetry(
            normalized,
            calculatedLines,
            idempotency,
            options.actorId,
            options.customerProfile,
          );
          return { order, created: true };
        }
        throw existingError;
      }
    }
    throw error;
  }
}

// createdAt is not unique. The ID tie-breaker keeps simultaneous orders on distinct pages.
export async function listOrders(filters: OrderListQuery) {
  const where: Prisma.OrderWhereInput = {};
  if (filters.orderType) where.orderType = filters.orderType;
  if (filters.status) where.status = filters.status;
  if (filters.paymentStatus) where.paymentStatus = filters.paymentStatus;
  if (filters.tableId) where.tableId = filters.tableId;
  if (filters.orderIds) where.id = { in: filters.orderIds };
  if (filters.deliverySessionId) {
    const session = filters.deliverySessionId;
    where.OR = [{ deliverySessionId: session }];
    // A legacy delivery without a session uses the order UUID in the detail URL.
    if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(session))
      where.OR.push({ id: session });
  }
  if (filters.shopDay) {
    where.createdAt = await shopDayBounds({
      startDateLabel: filters.shopDay,
      endDateLabel: filters.shopDay,
    });
  } else if (filters.startDate || filters.endDate) {
    where.createdAt = {};
    if (filters.startDate) where.createdAt.gte = filters.startDate;
    if (filters.endDate) where.createdAt.lte = filters.endDate;
  }
  const page = {
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    take: filters.limit + 1,
  } satisfies Prisma.OrderFindManyArgs;
  const splitTenders = { where: { voidedAt: null }, select: { amount: true } } as const;
  const orders =
    filters.view === "tableSummary"
      ? await prisma.order.findMany({
          ...page,
          select: {
            id: true,
            tableId: true,
            orderType: true,
            status: true,
            paymentStatus: true,
            grandTotal: true,
            splitBillId: true,
            splitTenders,
          },
        })
      : await prisma.order.findMany({
          ...page,
          include: {
            ...orderInclude,
            splitTenders,
            stripePayments: {
              select: { status: true, activeOrderId: true },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        });
  const more = orders.length > filters.limit;
  if (more) orders.pop();
  return { orders, nextCursor: more ? orders[orders.length - 1]!.id : null };
}

/**
 * Lists active dine-in orders for a specific table.
 * Used by the public customer table flow.
 */
export async function listActiveTableOrders(tableId: string) {
  if (!tableId) {
    return [];
  }

  return prisma.order.findMany({
    where: {
      tableId,
      orderType: "DINE_IN",
      status: { not: "CANCELLED" },
      paymentStatus: "UNPAID",
    },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Lists public status for customer-submitted orders.
 * Used by customer clients to detect cancelled or removed takeaway/delivery orders.
 */
export async function listPublicOrdersByIds(ids: string[]) {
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
      grandTotal: true,
      updatedAt: true,
      discountAmount: true,
      items: {
        select: {
          id: true,
          status: true,
          discountAmount: true,
          lineTotal: true,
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
export async function getOrderById(id: string) {
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      ...orderInclude,
      splitTenders: { where: { voidedAt: null }, select: { amount: true } },
    },
  });

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  return order;
}

function requireUnpaid(paymentStatus: PaymentStatus) {
  if (paymentStatus !== "UNPAID") {
    throw new ApiError(
      409,
      "This bill has already been settled. Refresh orders before continuing.",
      [],
      { code: "ORDER_SETTLED" },
    );
  }
}

export async function updateOrderStatus(id: string, status: OrderStatus, actorId?: string) {
  if (status === "CANCELLED") return cancelOrder(id, actorId);
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.order.findUnique({ where: { id }, include: orderInclude });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.status === status) return order;
    if (status === "COMPLETED" && order.paymentStatus === "UNPAID")
      throw new ApiError(409, "Collect the outstanding balance before completing this order.", [], {
        code: "PAYMENT_REQUIRED",
      });
    if (status === "OPEN" && order.paymentStatus === "UNPAID")
      await assertGroupAcceptsOrders(tx, order);
    if (order.splitBillId && order.paymentStatus === "UNPAID")
      throw new ApiError(409, "Finish the split payment before closing this order.");
    if (order.status === "CANCELLED")
      throw new ApiError(409, "Cancelled orders cannot be reopened");
    await recordAuditEvent(tx, actorId, id, {
      entityType: "Order",
      action: "STATUS_CHANGED",
      details: { from: order.status, to: status },
    });
    return tx.order.update({ where: { id }, data: { status }, include: orderInclude });
  });
}

export async function updateOrderDeliveryFee(id: string, deliveryFee: number, actorId?: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const existing = await tx.order.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Order not found");
    if (existing.orderType !== "DELIVERY")
      throw new ApiError(400, "Delivery fee can only be updated for delivery orders");
    if (existing.status === "CANCELLED") throw new ApiError(400, "Cannot update a cancelled order");
    requireUnpaid(existing.paymentStatus);
    if (existing.deliverySessionId) {
      await rebalanceDeliverySessionFee(tx, existing.deliverySessionId, {
        preferredOrderId: id,
        preferredFee: deliveryFee,
        actorId,
      });
    } else if (!existing.deliveryFee.equals(deliveryFee)) {
      await changeDeliveryFee(tx, existing, deliveryFee, actorId);
    }
    return tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
  });
}

async function changeDeliveryFee(
  tx: Prisma.TransactionClient,
  order: { id: string; subtotal: Prisma.Decimal; deliveryFee: Prisma.Decimal },
  deliveryFee: number,
  actorId?: string,
) {
  await assertNoCheckout(tx, [order.id]);
  await tx.order.update({
    where: { id: order.id },
    data: { deliveryFee, grandTotal: order.subtotal.plus(deliveryFee) },
  });
  await recordAuditEvent(tx, actorId, order.id, {
    entityType: "Order",
    action: "DELIVERY_FEE_CHANGED",
    details: { from: order.deliveryFee.toFixed(2), to: new Prisma.Decimal(deliveryFee).toFixed(2) },
  });
}

async function finishItemAddition(
  tx: Prisma.TransactionClient,
  order: { id: string; deliveryFee: Prisma.Decimal },
  itemId: string,
  sendToKitchen: boolean | undefined,
  actorId?: string,
) {
  await updateOrderTotals(tx, order.id, order.deliveryFee);
  await recordAuditEvent(tx, actorId, order.id, {
    entityType: "Order",
    action: "ITEM_ADDED",
    details: { itemIds: [itemId] },
  });
  const fullOrder = await tx.order.findUniqueOrThrow({
    where: { id: order.id },
    include: orderInclude,
  });
  if (fullOrder.automaticKitchen && sendToKitchen)
    await createKitchenPrintJobForOrderItemsRecord(tx, fullOrder, [itemId]);
  return fullOrder;
}

/**
 * Adds one menu item or manual charge to an unpaid order and recalculates totals.
 */
export async function addOrderItem(id: string, input: AddOrderItemInput, actorId?: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.order.findUnique({
      where: { id },
      select: {
        id: true,
        orderNumber: true,
        automaticKitchen: true,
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

    requireUnpaid(order.paymentStatus);
    await assertNoCheckout(tx, [id]);

    if (input.type === "CUSTOM") {
      if (input.printToKitchen && !order.automaticKitchen)
        throw new ApiError(
          409,
          "Kitchen tickets are off for this order. Clear the kitchen option.",
        );
      const unitPrice = input.unitPrice;
      const lineTotal = new Prisma.Decimal(unitPrice).times(input.quantity);

      const createdItem = await tx.orderItem.create({
        data: {
          orderId: id,
          menuItemId: null,
          manualName: input.name.trim(),
          manualReason: input.reason?.trim() || null,
          manualPrintToKitchen: Boolean(input.printToKitchen),
          sendToKitchen: Boolean(input.printToKitchen),
          quantity: input.quantity,
          unitPrice,
          addOnTotal: new Prisma.Decimal(0),
          modifierTotal: new Prisma.Decimal(0),
          boxFeeTotal: new Prisma.Decimal(0),
          lineTotal,
          customerNote: input.reason?.trim() || null,
        },
      });

      if (createdItem.sendToKitchen) {
        // Manual kitchen lines have no recipe. Record an explicit unknown cost.
        await tx.costSnapshot.create({
          data: { orderItemId: createdItem.id, basis: "RECIPE", totalCost: null },
        });
      }
      return finishItemAddition(tx, order, createdItem.id, input.printToKitchen, actorId);
    }

    const catalogDay = shopWeekday();
    const menuItem = await tx.menuItem.findFirst({
      where: { id: input.menuItemId, ...visibleCatalogItems(catalogDay) },
      include: {
        modifierGroups: { where: { modifierGroup: { isActive: true } } },
      },
    });

    if (!menuItem?.isAvailable) {
      throw new ApiError(400, "Menu item is not available");
    }

    if (menuItem.hasStockTracking && menuItem.stock != null) {
      const conflict = createStockConflict(menuItem, input.quantity);
      if (conflict) throwStockConflicts([conflict]);
    }

    const resolveOptions = await loadOrderOptions(tx, [input]);
    const line = calculateCatalogLine(order.orderType, {
      input: {
        menuItemId: menuItem.id,
        quantity: input.quantity,
        customerNote: input.customerNote ?? undefined,
      },
      menuItem,
      ...resolveOptions(menuItem, input),
    });
    await assertLinkedOptionsAvailable(tx, [line.validatedItem], catalogDay);
    const kitchenCosts: CostEvent[] = [];
    const createdItem = await insertCatalogLine(tx, order, line, kitchenCosts, actorId);
    await captureCosts(tx, kitchenCosts);
    return finishItemAddition(tx, order, createdItem.id, menuItem.sendToKitchen, actorId);
  });
}

/**
 * Cancels selected order items without cancelling the whole order unless no active items remain.
 */
export async function cancelOrderItems(id: string, orderItemIds: string[], actorId?: string) {
  const uniqueItemIds = [...new Set(orderItemIds)];
  if (uniqueItemIds.length === 0) {
    throw new ApiError(400, "Select at least one order item to cancel");
  }

  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.order.findUnique({
      where: { id },
      include: {
        items: {
          select: {
            id: true,
            menuItemId: true,
            trackedAtSale: true,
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

    requireUnpaid(order.paymentStatus);
    await assertNoCheckout(tx, [id]);

    const orderItemIdSet = new Set(order.items.map((item) => item.id));
    const invalidItemIds = uniqueItemIds.filter((itemId) => !orderItemIdSet.has(itemId));
    if (invalidItemIds.length > 0) {
      throw new ApiError(400, "One or more order items do not belong to this order");
    }

    const itemsToCancel = order.items.filter(
      (item) => uniqueItemIds.includes(item.id) && item.status !== "CANCELLED",
    );

    if (itemsToCancel.length === 0) {
      return tx.order.findUniqueOrThrow({
        where: { id },
        include: orderInclude,
      });
    }

    const cancelledIds = itemsToCancel.map((item) => item.id);
    await tx.orderItem.updateMany({
      where: {
        orderId: id,
        id: { in: cancelledIds },
        status: "ACTIVE",
      },
      data: { status: "CANCELLED" },
    });

    await syncKitchenCancellation(tx, id);

    await recordAuditEvent(tx, actorId, id, {
      entityType: "Order",
      action: "ITEMS_CANCELLED",
      details: { itemIds: cancelledIds },
    });
    await restoreTrackedStock(tx, itemsToCancel, order.orderNumber, actorId);

    const updatedItems = await tx.orderItem.findMany({
      where: { orderId: id },
      select: { status: true, lineTotal: true, discountAmount: true },
    });
    const activeSubtotal = sumActiveAmounts(updatedItems);
    const hasActiveItems = updatedItems.some((item) => item.status !== "CANCELLED");
    const nextStatus = hasActiveItems ? order.status : "CANCELLED";
    const nextGrandTotal = hasActiveItems ? activeSubtotal.plus(order.deliveryFee) : 0;

    await tx.order.update({
      where: { id },
      data: {
        status: nextStatus,
        subtotal: activeSubtotal,
        discountAmount: sumActiveAmounts(updatedItems, "discountAmount"),
        grandTotal: nextGrandTotal,
      },
    });

    if (
      nextStatus === "CANCELLED" &&
      order.deliverySessionId &&
      Number(order.deliveryFee ?? 0) > 0
    ) {
      await rebalanceDeliverySessionFee(tx, order.deliverySessionId, {
        preferredFee: Number(order.deliveryFee ?? 0),
        actorId,
      });
    }

    return tx.order.findUniqueOrThrow({
      where: { id },
      include: orderInclude,
    });
  });
}

/**
 * Cancels an order.
 */
export async function cancelOrder(id: string, actorId?: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.order.findUnique({
      where: { id },
      include: {
        items: {
          select: {
            id: true,
            menuItemId: true,
            trackedAtSale: true,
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
      return tx.order.findUniqueOrThrow({
        where: { id },
        include: orderInclude,
      });
    }

    requireUnpaid(order.paymentStatus);
    await assertNoCheckout(tx, [id]);
    const activeItems = order.items.filter((item) => item.status !== "CANCELLED");

    await tx.order.update({
      where: { id, paymentStatus: "UNPAID" },
      data: { status: "CANCELLED" },
    });
    await recordAuditEvent(tx, actorId, id, { entityType: "Order", action: "CANCELLED" });

    await tx.orderItem.updateMany({
      where: {
        orderId: id,
        status: "ACTIVE",
      },
      data: { status: "CANCELLED" },
    });

    await syncKitchenCancellation(tx, id);

    await restoreTrackedStock(tx, activeItems, order.orderNumber, actorId);

    if (order.deliverySessionId && Number(order.deliveryFee ?? 0) > 0) {
      await rebalanceDeliverySessionFee(tx, order.deliverySessionId, {
        preferredFee: Number(order.deliveryFee ?? 0),
        actorId,
      });
    }

    return tx.order.findUniqueOrThrow({
      where: { id },
      include: orderInclude,
    });
  });
}