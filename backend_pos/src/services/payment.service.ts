import { awardOrders } from "./loyaltyLedger";
/**
 * Payment Service
 *
 * Handles payment operations for orders.
 * Supports manual confirmation of CASH and PROMPTPAY payments.
 */

import { createHash, randomUUID } from "node:crypto";
import { recordAuditEvent } from "./auditLog.service";
import { assertStaffTender, staffCheckoutRules } from "./orderingDefaults.service";
import { ledgerRows, splitSummary } from "./splitLedger";
import { recordShiftPayment } from "./cashShift.service";
import { assertNoCheckout, lockShopOrders } from "./orderLock";
import { OrderType, Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { emitPaymentConfirmed } from "../socket";
import { ApiError } from "../utils/errors";
import { orderInclude } from "./order.service";
import { demoPaymentNote } from "../demo/presentation";
import type {
  ConfirmOrderGroupPaymentInput,
  ConfirmPaymentInput,
} from "../validators/payment.validator";

// ============================================================================
// Type Definitions
// ============================================================================

interface PaymentInfo {
  id: string;
  tableId: string | null;
  orderNumber: string;
  grandTotal: number;
  paymentStatus: string;
  paymentMethod: string | null;
  paymentId: string | null;
  paidAt: Date | null;
  receivedAmount: number | null;
  changeAmount: number | null;
  paymentNote: string | null;
  status: string;
}

export interface OrderGroupPaymentInfo {
  orderIds: string[];
  orders: PaymentInfo[];
  totalAmount: number;
  paymentMethod: string;
  paymentId: string;
  paidAt: Date;
  receivedAmount: number | null;
  changeAmount: number;
  paymentNote: string | null;
}

type LockedPaymentOrder = {
  id: string;
  orderNumber: string;
  orderType: string;
  status: string;
  paymentStatus: string;
  grandTotal: Prisma.Decimal;
  tableId: string | null;
  deliverySessionId: string | null;
};

// ============================================================================
// Exported Functions
// ============================================================================

/**
 * Gets payment information for an order by order number.
 *
 * Rules:
 * - Order must exist
 * - Returns all payment-related fields
 * - Returns 404 if order not found
 */
const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const getOrderWhereByReference = (orderReference: string) =>
  isUuid(orderReference)
    ? { OR: [{ id: orderReference }, { orderNumber: orderReference }] }
    : { orderNumber: orderReference };

const paymentSelection = {
  id: true,
  tableId: true,
  orderNumber: true,
  grandTotal: true,
  paymentStatus: true,
  paymentMethod: true,
  paymentId: true,
  paidAt: true,
  receivedAmount: true,
  changeAmount: true,
  paymentNote: true,
  status: true,
} as const;

const toPaymentInfo = (order: {
  id: string;
  tableId: string | null;
  orderNumber: string;
  grandTotal: Prisma.Decimal;
  paymentStatus: string;
  paymentMethod: string | null;
  paymentId: string | null;
  paidAt: Date | null;
  receivedAmount: Prisma.Decimal | null;
  changeAmount: Prisma.Decimal | null;
  paymentNote: string | null;
  status: string;
}): PaymentInfo => ({
  ...order,
  grandTotal: Number(order.grandTotal),
  receivedAmount: order.receivedAmount == null ? null : Number(order.receivedAmount),
  changeAmount: order.changeAmount == null ? null : Number(order.changeAmount),
});

export async function getPaymentByOrderNumber(orderNumber: string): Promise<PaymentInfo> {
  const order = await prisma.order.findFirst({
    where: getOrderWhereByReference(orderNumber),
    select: paymentSelection,
  });

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  return toPaymentInfo(order);
}

type PaymentGroup =
  | { orderType: typeof OrderType.DINE_IN; tableId: string }
  | { orderType: typeof OrderType.DELIVERY; deliverySessionId: string }
  | { id: string };

export const getPaymentGroupWhere = (
  order: Pick<LockedPaymentOrder, "id" | "orderType" | "tableId" | "deliverySessionId">,
): PaymentGroup => {
  if (order.orderType === "DINE_IN" && order.tableId) {
    return { orderType: "DINE_IN", tableId: order.tableId };
  }

  if (order.orderType === "DELIVERY" && order.deliverySessionId) {
    return { orderType: "DELIVERY", deliverySessionId: order.deliverySessionId };
  }

  // Legacy deliveries/dine-in records may predate their grouping identifiers.
  // They remain payable as one isolated order rather than being guessed into a group.
  if (
    order.orderType === "TAKEAWAY" ||
    (order.orderType === "DELIVERY" && !order.deliverySessionId) ||
    (order.orderType === "DINE_IN" && !order.tableId)
  ) {
    return { id: order.id };
  }

  throw new ApiError(409, "The selected order does not have a valid payment group", [], {
    code: "INVALID_PAYMENT_GROUP",
  });
};

const getPaymentGroupSql = (group: PaymentGroup) => {
  if ("id" in group) return Prisma.sql`id = ${group.id}::uuid`;
  if (group.orderType === "DINE_IN") {
    return Prisma.sql`"orderType" = ${group.orderType}::"OrderType" AND "tableId" = ${group.tableId}::uuid`;
  }
  return Prisma.sql`"orderType" = ${group.orderType}::"OrderType" AND "deliverySessionId" = ${group.deliverySessionId}`;
};

const getPaymentTotal = (orders: { grandTotal: Prisma.Decimal }[]) =>
  orders.reduce((sum, order) => sum.plus(order.grandTotal), new Prisma.Decimal(0));

// Compare the complete server snapshot, including equal-total edits and changed group membership.
export function pricingVersion(
  orders: {
    id: string;
    updatedAt: Date;
    splitBillId: string | null;
    grandTotal: Prisma.Decimal;
    deliveryFee: Prisma.Decimal;
    items: {
      id: string;
      status: string;
      updatedAt: Date;
      unitPrice: Prisma.Decimal;
      quantity: number;
      lineTotal: Prisma.Decimal;
      discountAmount: Prisma.Decimal;
    }[];
  }[],
) {
  const rows = orders
    .map((o) => [
      o.id,
      o.updatedAt.toISOString(),
      o.splitBillId,
      o.grandTotal,
      o.deliveryFee,
      o.items
        .filter((i) => i.status === "ACTIVE")
        .map((i) =>
          [
            i.id,
            i.updatedAt.toISOString(),
            i.unitPrice,
            i.quantity,
            i.lineTotal,
            i.discountAmount,
          ].join(":"),
        )
        .sort(),
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

export async function getOrderGroupPaymentReview(orderReference: string) {
  return prisma.$transaction(
    async (tx) => {
      const anchor = await tx.order.findFirst({
        where: getOrderWhereByReference(orderReference),
        select: {
          id: true,
          orderType: true,
          tableId: true,
          deliverySessionId: true,
          status: true,
          paymentStatus: true,
        },
      });
      if (!anchor) throw new ApiError(404, "Order not found");
      // A reused table or delivery session may already belong to a new bill.
      // Review and anchor eligibility must use the same database snapshot.
      if (anchor.status !== "OPEN" || anchor.paymentStatus !== "UNPAID")
        return { orders: [], totalAmount: 0 };

      const orders = await tx.order.findMany({
        where: { ...getPaymentGroupWhere(anchor), status: "OPEN", paymentStatus: "UNPAID" },
        include: {
          ...orderInclude,
          splitTenders: { where: { voidedAt: null }, select: { amount: true } },
          stripePayments: {
            where: { activeOrderId: { not: null } },
            select: { status: true, activeOrderId: true },
          },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const billId = orders[0]?.splitBillId;
      return {
        ...(orders.length ? { checkoutRules: await staffCheckoutRules(tx) } : {}),
        ...(billId
          ? { split: splitSummary(await ledgerRows(tx, billId), getPaymentTotal(orders)) }
          : {}),
        orders,
        totalAmount: Number(getPaymentTotal(orders)),
        ...(orders.length && { discountVersion: pricingVersion(orders) }),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

const assertSamePaymentGroup = (orders: LockedPaymentOrder[]) => {
  const first = orders[0]!;
  for (const order of orders.slice(1)) {
    const sameTable =
      first.orderType === "DINE_IN" &&
      order.orderType === "DINE_IN" &&
      Boolean(first.tableId) &&
      order.tableId === first.tableId;
    const sameDelivery =
      first.orderType === "DELIVERY" &&
      order.orderType === "DELIVERY" &&
      Boolean(first.deliverySessionId) &&
      order.deliverySessionId === first.deliverySessionId;

    if (!sameTable && !sameDelivery) {
      throw new ApiError(409, "All selected orders must belong to one payment group", [], {
        code: "MIXED_PAYMENT_GROUP",
      });
    }
  }

  if (first.orderType === "TAKEAWAY" && orders.length !== 1) {
    throw new ApiError(409, "Takeaway orders must be confirmed separately", [], {
      code: "MIXED_PAYMENT_GROUP",
    });
  }
};

/**
 * Confirms one complete table, delivery, or takeaway payment in a single transaction.
 * The caller supplies the exact order snapshot it reviewed; a changed group is rejected
 * instead of silently charging a different amount.
 */
export async function confirmOrderGroupPayment(
  payload: ConfirmOrderGroupPaymentInput,
  actorId?: string,
): Promise<OrderGroupPaymentInfo> {
  const requestedOrderIds = [...payload.orderIds].sort();

  const payment = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    await assertStaffTender(tx, payload.paymentMethod);
    const selectedOrders = await tx.order.findMany({
      where: { id: { in: requestedOrderIds } },
      select: {
        id: true,
        orderNumber: true,
        orderType: true,
        status: true,
        paymentStatus: true,
        grandTotal: true,
        tableId: true,
        deliverySessionId: true,
      },
    });

    if (selectedOrders.length !== requestedOrderIds.length) {
      throw new ApiError(404, "One or more selected orders no longer exist", [], {
        code: "PAYMENT_ORDER_NOT_FOUND",
      });
    }

    assertSamePaymentGroup(selectedOrders);
    await assertNoCheckout(tx, requestedOrderIds);
    const groupWhere = getPaymentGroupSql(getPaymentGroupWhere(selectedOrders[0]!));

    // Every request for this table/delivery locks the same complete payable set in
    // the same order. Selected terminal rows are included so a concurrent retry sees
    // the committed state without allowing a stale writer to overwrite it.
    const lockedGroup = await tx.$queryRaw<LockedPaymentOrder[]>(Prisma.sql`
      SELECT id, "orderNumber", "orderType", status, "paymentStatus", "grandTotal",
             "tableId", "deliverySessionId"
      FROM "Order"
      WHERE ${groupWhere}
        AND (
          (status = 'OPEN'::"OrderStatus" AND "paymentStatus" = 'UNPAID'::"PaymentStatus")
          OR id IN (${Prisma.join(requestedOrderIds.map((id) => Prisma.sql`${id}::uuid`))})
        )
      ORDER BY id
      FOR UPDATE
    `);

    const lockedById = new Map(lockedGroup.map((order) => [order.id, order]));
    const lockedOrders = requestedOrderIds
      .map((id) => lockedById.get(id))
      .filter((order): order is LockedPaymentOrder => Boolean(order));

    if (lockedOrders.length !== requestedOrderIds.length) {
      throw new ApiError(409, "The selected payment group changed", [], {
        code: "PAYMENT_GROUP_CHANGED",
      });
    }

    const unavailable = lockedOrders.find(
      (order) => order.status !== "OPEN" || order.paymentStatus !== "UNPAID",
    );
    if (unavailable) {
      throw new ApiError(409, `Order ${unavailable.orderNumber} is no longer payable`, [], {
        code: "PAYMENT_ALREADY_PROCESSED",
      });
    }

    const payableGroup = lockedGroup.filter(
      (order) => order.status === "OPEN" && order.paymentStatus === "UNPAID",
    );

    const currentOrderIds = payableGroup.map((order) => order.id).sort();
    const totalAmount = getPaymentTotal(payableGroup);
    if (
      currentOrderIds.length !== requestedOrderIds.length ||
      currentOrderIds.some((id, index) => id !== requestedOrderIds[index]) ||
      (payload.expectedTotal !== undefined && !totalAmount.equals(payload.expectedTotal))
    ) {
      throw new ApiError(
        409,
        "The unpaid order group changed. Review the total and try again.",
        [],
        {
          code: "PAYMENT_GROUP_CHANGED",
          details: {
            orderIds: currentOrderIds,
            totalAmount: Number(totalAmount),
          },
        },
      );
    }

    let receivedAmount: Prisma.Decimal | null = null;
    let changeAmount = new Prisma.Decimal(0);

    if (payload.paymentMethod === "CASH") {
      receivedAmount = new Prisma.Decimal(payload.receivedAmount!);
      if (receivedAmount.lessThan(totalAmount)) {
        throw new ApiError(
          400,
          `Insufficient amount. Required: ${totalAmount}, Received: ${receivedAmount}`,
        );
      }
      changeAmount = receivedAmount.minus(totalAmount);
    } else if (payload.receivedAmount != null) {
      receivedAmount = new Prisma.Decimal(payload.receivedAmount);
    }

    const paymentId = randomUUID();
    const paidAt = new Date();
    let updatedCount = 0;
    for (const [index, order] of payableGroup.entries()) {
      const receivesGroupChange = index === payableGroup.length - 1;
      const orderReceivedAmount =
        payload.paymentMethod === "CASH"
          ? receivesGroupChange
            ? order.grandTotal.plus(changeAmount)
            : order.grandTotal
          : receivedAmount;
      const orderChangeAmount =
        payload.paymentMethod === "CASH" && receivesGroupChange
          ? changeAmount
          : new Prisma.Decimal(0);
      const update = await tx.order.updateMany({
        where: {
          id: order.id,
          status: "OPEN",
          paymentStatus: "UNPAID",
        },
        data: {
          paymentStatus: "PAID",
          paymentMethod: payload.paymentMethod,
          paymentId,
          paidAt,
          receivedAmount: orderReceivedAmount,
          changeAmount: orderChangeAmount,
          paymentNote: demoPaymentNote(payload.paymentNote),
        },
      });
      updatedCount += update.count;
    }

    if (updatedCount !== requestedOrderIds.length) {
      throw new ApiError(409, "The payment group changed while it was being confirmed", [], {
        code: "PAYMENT_GROUP_CHANGED",
      });
    }

    await awardOrders(tx, requestedOrderIds, actorId);
    await recordShiftPayment(tx, {
      paymentId,
      actorId: actorId ?? null,
      kind: payload.paymentMethod,
      amount: totalAmount,
      createdAt: paidAt,
    });
    await recordAuditEvent(tx, actorId, paymentId, {
      entityType: "Payment",
      action: "CONFIRMED",
      details: {
        orderIds: requestedOrderIds,
        method: payload.paymentMethod,
        total: totalAmount.toFixed(2),
      },
    });
    const updatedOrders = await tx.order.findMany({
      where: { id: { in: requestedOrderIds } },
      orderBy: { id: "asc" },
      select: paymentSelection,
    });

    return {
      orderIds: requestedOrderIds,
      orders: updatedOrders.map(toPaymentInfo),
      totalAmount: Number(totalAmount),
      paymentMethod: payload.paymentMethod,
      paymentId,
      paidAt,
      receivedAmount: receivedAmount == null ? null : Number(receivedAmount),
      changeAmount: Number(changeAmount),
      paymentNote: demoPaymentNote(payload.paymentNote),
    };
  });

  // The transaction has committed at this point. Realtime delivery is best-effort
  // and must never turn a successful payment into an HTTP failure.
  try {
    emitPaymentConfirmed(payment);
  } catch {
    // Open screens can still refresh from the database if sockets are unavailable.
  }

  return payment;
}

/**
 * Confirms payment for an order.
 *
 * Rules:
 * 1. Order must exist (404)
 * 2. Order must not be cancelled (400)
 * 3. Order must not be completed (400)
 * 4. Order must not already be paid (400)
 * 5. For CASH: receivedAmount must be >= grandTotal
 * 6. For PROMPTPAY: changeAmount = 0
 *
 * Returns updated payment data.
 */
export async function confirmPayment(
  orderNumber: string,
  payload: ConfirmPaymentInput,
  actorId?: string,
): Promise<PaymentInfo> {
  const order = await prisma.order.findFirst({
    where: getOrderWhereByReference(orderNumber),
    select: { id: true },
  });

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  const result = await confirmOrderGroupPayment(
    {
      orderIds: [order.id],
      ...payload,
    },
    actorId,
  );
  return result.orders[0]!;
}
