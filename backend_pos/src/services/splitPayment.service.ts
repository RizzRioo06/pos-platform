import { assertStaffTender } from "./orderingDefaults.service";
import { reconcileAwards } from "./loyaltyLedger";
import { randomUUID } from "node:crypto";
import { Prisma, type SplitTender } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { money } from "../validators/money";
import { ApiError } from "../utils/errors";
import { emitOrderUpdated, emitPaymentConfirmed } from "../socket";
import { assertNoStripeCheckout, lockShopOrders } from "./orderLock";
import {
  getOrderGroupPaymentReview,
  getPaymentGroupWhere,
  pricingVersion,
} from "./payment.service";
import { recordAuditEvent } from "./auditLog.service";
import { recordShiftPayment } from "./cashShift.service";
import {
  canRefundManually,
  ledgerRows,
  minorUnits,
  settleSplit,
  splitConflict,
  splitSummary,
} from "./splitLedger";

const id = z.string().uuid();
const share = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("CUSTOM") }),
  z.strictObject({ mode: z.literal("EQUAL"), people: z.number().int().min(2).max(100) }),
  z.strictObject({
    mode: z.literal("ITEMS"),
    itemIds: z
      .array(id)
      .min(1)
      .max(500)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
]);
export const collectInput = z.strictObject({
  requestId: id,
  version: z.string().length(64),
  previousId: id.nullable(),
  share,
  amount: money.positive(),
  tender: z.discriminatedUnion("method", [
    z.strictObject({ method: z.literal("CASH"), received: money.positive() }),
    z.strictObject({ method: z.literal("PROMPTPAY"), verified: z.literal(true) }),
  ]),
});
export const returnInput = z.strictObject({
  requestId: id,
  tenderId: id,
  amount: money.positive(),
  expectedRemaining: money.positive(),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\p{Cc}]+$/u),
  returned: z.literal(true),
  action: z.enum(["VOID", "REFUND"]),
});
type Collection = z.infer<typeof collectInput>;
type Line = { id: string; lineTotal: Prisma.Decimal };
function verifyShare(input: Collection, rows: SplitTender[], lines: Line[], remaining: number) {
  const selection = input.share;
  const amount = minorUnits(new Prisma.Decimal(input.amount));
  if (amount > remaining || (!rows.length && amount === remaining))
    throw new ApiError(
      400,
      "Choose a partial amount for the first payment and stay within the balance.",
    );
  if (rows.length && rows[0]!.mode !== selection.mode) throw splitConflict();
  if (selection.mode === "EQUAL") {
    if (rows.length && rows[0]!.people !== selection.people) throw splitConflict();
    const count = selection.people - rows.length;
    if (count <= 0 || remaining < count || amount !== Math.ceil(remaining / count))
      throw new ApiError(400, "Check the equal share amount and number of people.");
  }
  if (selection.mode === "ITEMS") {
    const used = new Set(rows.flatMap((t) => t.itemIds));
    const available = lines.filter((l) => !used.has(l.id) && l.lineTotal.gt(0));
    const selected = available.filter((l) => selection.itemIds.includes(l.id));
    if (selected.length !== selection.itemIds.length) throw splitConflict();
    // Any delivery fee belongs to the last payer. Extras and discounts are already in lineTotal.
    const due =
      selected.length === available.length
        ? remaining
        : selected.reduce((sum, l) => sum + minorUnits(l.lineTotal), 0);
    if (due !== amount) throw splitConflict();
  }
}

async function notifyReview(id: string) {
  const review = await getOrderGroupPaymentReview(id);
  try {
    for (const o of review.orders) emitOrderUpdated(o);
  } catch {
    /* Clients can refresh the committed bill. */
  }
  return review;
}

export async function collectShare(orderId: string, input: Collection, actorId: string) {
  const result = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    await assertStaffTender(tx, input.tender.method);
    const anchor = await tx.order.findUnique({ where: { id: orderId } });
    if (
      !anchor ||
      anchor.status !== "OPEN" ||
      anchor.paymentStatus !== "UNPAID" ||
      (await tx.splitTender.findUnique({ where: { requestId: input.requestId } }))
    )
      throw splitConflict();
    const orders = await tx.order.findMany({
      where: { ...getPaymentGroupWhere(anchor), paymentStatus: "UNPAID", status: "OPEN" },
      include: { items: { where: { status: "ACTIVE" } } },
    });
    if (
      orders.some((o) => o.splitBillId !== anchor.splitBillId) ||
      pricingVersion(orders) !== input.version
    )
      throw splitConflict();
    const orderIds = orders.map((o) => o.id);
    await assertNoStripeCheckout(tx, orderIds);
    const total = orders.reduce((sum, o) => {
      const subtotal = o.items.reduce((n, i) => n.plus(i.lineTotal), new Prisma.Decimal(0));
      if (!subtotal.equals(o.subtotal) || !subtotal.plus(o.deliveryFee).equals(o.grandTotal))
        throw splitConflict();
      return sum.plus(o.grandTotal);
    }, new Prisma.Decimal(0));
    const billId = anchor.splitBillId ?? randomUUID();
    const rows = await ledgerRows(tx, billId);
    if ((rows[rows.length - 1]?.id ?? null) !== input.previousId) throw splitConflict();
    const balance = total.minus(splitSummary(rows, total).paid);
    verifyShare(
      input,
      rows,
      orders.flatMap((o) => o.items),
      minorUnits(balance),
    );
    const received = input.tender.method === "CASH" ? input.tender.received : input.amount;
    if (received < input.amount)
      throw new ApiError(400, "The cash received is less than the share.");
    const position = (await tx.splitTender.count({ where: { billId } })) + 1;
    const row = await tx.splitTender.create({
      data: {
        billId,
        orderId,
        position,
        actorId,
        requestId: input.requestId,
        method: input.tender.method,
        mode: input.share.mode,
        amount: input.amount,
        received,
        itemIds: input.share.mode === "ITEMS" ? input.share.itemIds : [],
        people: input.share.mode === "EQUAL" ? input.share.people : null,
      },
    });
    await tx.order.updateMany({
      where: { id: { in: orderIds } },
      data: { splitBillId: billId, updatedAt: new Date() },
    });
    await recordShiftPayment(tx, {
      paymentId: row.id,
      kind: input.tender.method,
      amount: row.amount,
      actorId,
      createdAt: row.createdAt,
    });
    await recordAuditEvent(tx, actorId, row.id, {
      entityType: "Payment",
      action: "SHARE_COLLECTED",
      details: { orderIds, method: row.method, total: row.amount.toFixed(2) },
    });
    if (balance.equals(row.amount)) return settleSplit(tx, billId, row.createdAt, actorId);
    return null;
  });
  if (!result) return { review: await notifyReview(orderId) };
  try {
    emitPaymentConfirmed(result);
  } catch {
    /* Refresh after a socket disconnect. */
  }
  return { payment: result };
}

export async function returnShare(
  orderId: string,
  input: z.infer<typeof returnInput>,
  actorId: string,
) {
  await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const anchor = await tx.order.findUnique({ where: { id: orderId } });
    const row = await tx.splitTender.findUnique({
      where: { id: input.tenderId },
      include: { refunds: true },
    });
    if (
      !anchor?.splitBillId ||
      !row ||
      row.billId !== anchor.splitBillId ||
      row.voidedAt ||
      row.stripePaymentId ||
      (await tx.splitRefund.findUnique({ where: { requestId: input.requestId } }))
    )
      throw splitConflict();
    const orders = await tx.order.findMany({
      where: { splitBillId: row.billId },
      include: { items: true },
    });
    const orderIds = orders.map((o) => o.id);
    await assertNoStripeCheckout(tx, orderIds);
    const remaining = row.refunds.reduce((n, r) => n.minus(r.amount), row.amount);
    if (!remaining.equals(input.expectedRemaining) || remaining.lt(input.amount))
      throw splitConflict();
    if (input.action === "VOID") {
      const tenders = await ledgerRows(tx, row.billId);
      if (
        anchor.paymentStatus !== "UNPAID" ||
        !row.amount.equals(input.amount) ||
        tenders[tenders.length - 1]?.id !== row.id
      )
        throw splitConflict();
      if (
        await tx.printJob.findFirst({
          where: {
            orderId: { in: orderIds },
            payload: { path: ["receiptDocument"], equals: row.id },
            status: { notIn: ["FAILED", "PRINTED", "CANCELLED"] },
          },
        })
      )
        throw new ApiError(409, "Wait for this share receipt to finish printing.");
      await tx.splitTender.update({ where: { id: row.id }, data: { voidedAt: new Date() } });
      await tx.order.updateMany({
        where: { splitBillId: row.billId },
        data: { splitBillId: tenders.length === 1 ? null : row.billId, updatedAt: new Date() },
      });
    } else if (anchor.paymentStatus !== "PAID" || !canRefundManually(orders)) {
      throw new ApiError(409, "For stock-tracked retail sales, use item returns after settlement.");
    }
    const refund = await tx.splitRefund.create({
      data: {
        requestId: input.requestId,
        tenderId: row.id,
        amount: input.amount,
        actorId,
        reason: input.reason,
      },
    });
    if (input.action === "REFUND") await reconcileAwards(tx, orderIds, actorId);
    if (row.method === "CASH")
      await recordShiftPayment(tx, {
        paymentId: refund.id,
        kind: "CASH_REFUND",
        amount: refund.amount,
        actorId,
        createdAt: refund.createdAt,
      });
    await recordAuditEvent(tx, actorId, row.id, {
      entityType: "Payment",
      action: input.action === "VOID" ? "SHARE_RETURNED" : "SHARE_REFUNDED",
      details: { orderIds, method: row.method, total: refund.amount.toFixed(2) },
    });
  });
  if (input.action === "VOID") return { review: await notifyReview(orderId) };
  return { refunded: true };
}
