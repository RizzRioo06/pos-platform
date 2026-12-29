import { awardOrders } from "./loyaltyLedger";
import { Prisma, type SplitTender } from "@prisma/client";
import { ApiError } from "../utils/errors";
import { recordAuditEvent } from "./auditLog.service";

type Tx = Prisma.TransactionClient;
export const minorUnits = (value: Prisma.Decimal) => value.times(100).toNumber();
export const baht = (value: number) => new Prisma.Decimal(value).div(100);
export const splitConflict = () =>
  new ApiError(
    409,
    "The split bill changed. Check the recorded payments before collecting again.",
    [],
    { code: "PAYMENT_GROUP_CHANGED" },
  );
export const ledgerRows = (tx: Tx, billId: string) =>
  tx.splitTender.findMany({ where: { billId, voidedAt: null }, orderBy: { position: "asc" } });
export function splitSummary(rows: SplitTender[], total: Prisma.Decimal) {
  const paid = rows.reduce((sum, t) => sum + minorUnits(t.amount), 0);
  const remaining = minorUnits(total) - paid;
  if (remaining < 0) throw splitConflict();
  return {
    paid: paid / 100,
    remaining: remaining / 100,
    tenders: rows.map((t) => ({
      id: t.id,
      method: t.method,
      mode: t.mode,
      amount: t.amount.toNumber(),
      received: t.received.toNumber(),
      people: t.people,
      itemIds: t.itemIds,
      createdAt: t.createdAt,
    })),
  };
}

// Only one order can be authorized by a customer's private checkout key.
// Multi-order groups require a cashier who can see the complete bill.
export async function onlineBalance(
  tx: Tx,
  order: { grandTotal: Prisma.Decimal; splitBillId: string | null },
) {
  if (!order.splitBillId) return minorUnits(order.grandTotal);
  if ((await tx.order.count({ where: { splitBillId: order.splitBillId } })) !== 1) return null;
  const rows = await ledgerRows(tx, order.splitBillId);
  return minorUnits(order.grandTotal) - rows.reduce((sum, t) => sum + minorUnits(t.amount), 0);
}

export async function settleSplit(tx: Tx, billId: string, paidAt: Date, actorId?: string) {
  const group = await tx.order.findMany({ where: { splitBillId: billId }, orderBy: { id: "asc" } });
  const total = group.reduce((sum, o) => sum.plus(o.grandTotal), new Prisma.Decimal(0));
  const rows = await ledgerRows(tx, billId);
  if (!group.length || !rows.length || splitSummary(rows, total).remaining !== 0)
    throw splitConflict();
  const updated = await tx.order.updateMany({
    where: { splitBillId: billId, status: "OPEN", paymentStatus: "UNPAID" },
    data: {
      paymentStatus: "PAID",
      paymentMethod: "SPLIT",
      paymentId: billId,
      paidAt,
    },
  });
  if (updated.count !== group.length) throw splitConflict();
  const orderIds = group.map((o) => o.id);
  await awardOrders(tx, orderIds, actorId);
  await recordAuditEvent(tx, actorId, billId, {
    entityType: "Payment",
    action: "CONFIRMED",
    details: { orderIds, method: "SPLIT", total: total.toFixed(2) },
  });
  const orders = await tx.order.findMany({
    where: { splitBillId: billId },
    select: {
      id: true,
      orderNumber: true,
      tableId: true,
      paymentId: true,
      paymentStatus: true,
      paymentMethod: true,
      paidAt: true,
      grandTotal: true,
    },
  });
  return {
    orderIds,
    orders,
    totalAmount: total.toNumber(),
    paymentMethod: "SPLIT" as const,
    paymentId: billId,
    paidAt,
    receivedAmount: rows.reduce((sum, t) => sum + minorUnits(t.received), 0) / 100,
    changeAmount: rows.reduce((sum, t) => sum + minorUnits(t.received.minus(t.amount)), 0) / 100,
    paymentNote: null,
  };
}

export const canRefundManually = (
  orders: {
    items: {
      trackedAtSale: boolean | null;
      soldSku: string | null;
      sendToKitchen: boolean;
      status: string;
    }[];
  }[],
) =>
  !orders.some((o) =>
    o.items.some((i) => i.status === "ACTIVE" && i.trackedAtSale && i.soldSku && !i.sendToKitchen),
  );
