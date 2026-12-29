import { reconcileAwards } from "./loyaltyLedger";
import { SETTLEMENT_CURRENCY } from "../config/shopDefaults";
import Stripe from "stripe";
import { Prisma, type StripeRefund } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { lockShopOrders } from "./orderLock";
import { recordAuditEvent } from "./auditLog.service";
import { claimEvent, stripeClient, verify, type Receipt } from "./stripeCheckout.service";

const terminal = ["succeeded", "failed", "canceled"];
const reserved = (r: StripeRefund) => !["failed", "canceled"].includes(r.status);
export async function applyRefund(r: Stripe.Refund, event?: Receipt) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    await saveRefund(tx, r, event);
  });
}

async function saveRefund(tx: Prisma.TransactionClient, r: Stripe.Refund, event?: Receipt) {
  verify(
    typeof r.payment_intent === "string" &&
      r.status &&
      r.currency === SETTLEMENT_CURRENCY &&
      r.amount > 0,
  );
  const intentId = r.payment_intent,
    status = r.status;
  const p = await tx.stripePayment.findUnique({
    where: { intentId },
    include: { refunds: true },
  });
  if (!p) throw new ApiError(409, "Awaiting payment.");
  if (r.metadata?.orderId) verify(r.metadata.orderId === p.orderId);
  if (r.metadata?.paymentId) verify(r.metadata.paymentId === p.id);
  verify(p.paidAt && p.chargeId === r.charge && r.currency === p.currency);
  if (!(await claimEvent(tx, event))) return;
  const existing = p.refunds.find(
    (row) => row.refundId === r.id || row.id === r.metadata?.requestId,
  );
  if (existing) {
    verify(existing.amount === r.amount && (!existing.refundId || existing.refundId === r.id));
    // Banks can return a previously successful refund. Only a fresh Stripe
    // read reporting failure/cancellation can reverse a recorded success.
    if (
      terminal.includes(existing.status) &&
      !(existing.status === "succeeded" && ["failed", "canceled"].includes(status))
    )
      return;
  }
  const data = {
    refundId: r.id,
    status,
    amount: r.amount,
    succeededAt: status === "succeeded" ? new Date() : null,
  };
  if (existing) await tx.stripeRefund.update({ where: { id: existing.id }, data });
  else await tx.stripeRefund.create({ data: { ...data, paymentId: p.id } });
  if (existing && ["failed", "canceled"].includes(status)) {
    // The shop lock also serializes receipt requests and device claims.
    // Do not issue proof for a reversal, or relabel an already printed document.
    await tx.printJob.updateMany({
      where: {
        printType: "RECEIPT",
        orderId: p.orderId,
        payload: { path: ["receiptDocument"], equals: existing.id },
        status: { in: ["PENDING", "QUEUED", "RETRYING", "DISPATCHED", "RECEIVED"] },
      },
      data: { status: "CANCELLED", errorCode: "REFUND_REVERSED" },
    });
  }
  const total =
    (
      await tx.stripeRefund.aggregate({
        where: { paymentId: p.id, status: "succeeded" },
        _sum: { amount: true },
      })
    )._sum.amount ?? 0;
  await reconcileAwards(tx, [p.orderId], existing?.actorId ?? undefined);
  verify(total <= p.amount);
  const paymentStatus =
    total === 0 ? "PAID" : total === p.amount ? "REFUNDED" : "PARTIALLY_REFUNDED";
  if (p.status !== paymentStatus)
    await tx.stripePayment.update({
      where: { id: p.id },
      data: { status: paymentStatus },
    });
}

// Read every page before taking the shop lock. Never infer a failure from an
// absent refund or submit a new refund while checking the provider.
export async function reconcileRefunds(intentId: string, chargeId: string) {
  const rows: Stripe.Refund[] = [];
  for await (const refund of stripeClient().refunds.list({
    payment_intent: intentId,
    limit: 100,
  })) {
    verify(refund.payment_intent === intentId && refund.charge === chargeId);
    rows.push(refund);
  }
  if (!rows.length) return;
  // Apply reversals before replacements so the outstanding sum cannot
  // temporarily exceed the payment when two webhooks were missed.
  rows.sort((a, b) => Number(a.status === "succeeded") - Number(b.status === "succeeded"));
  await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    for (const row of rows) await saveRefund(tx, row);
  });
}

export async function requestRefund(
  orderId: string,
  actorId: string,
  input: { requestId: string; amount: number; expectedRemaining: number },
) {
  const client = stripeClient();
  const { row, intentId } = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const p = await tx.stripePayment.findFirst({
      where: { orderId, paidAt: { not: null } },
      include: { refunds: true },
    });
    if (!p?.intentId) throw new ApiError(409, "Select a settled Stripe payment.");
    const previous = p.refunds.find((r) => r.id === input.requestId);
    if (previous) {
      verify(previous.amount === input.amount);
      return { row: previous, intentId: p.intentId };
    }
    const remaining = p.amount - p.refunds.filter(reserved).reduce((sum, r) => sum + r.amount, 0);
    if (
      input.expectedRemaining !== remaining ||
      input.amount > remaining ||
      p.refunds.some((r) => !terminal.includes(r.status))
    )
      throw new ApiError(
        409,
        "Refund balance changed or a refund is pending. Refresh the payment.",
      );
    const row = await tx.stripeRefund.create({
      data: {
        id: input.requestId,
        paymentId: p.id,
        actorId,
        amount: input.amount,
        status: "requesting",
      },
    });
    await recordAuditEvent(tx, actorId, p.id, {
      entityType: "Payment",
      action: "REFUND_REQUESTED",
      details: {
        orderIds: [orderId],
        method: p.method!,
        total: new Prisma.Decimal(input.amount).div(100).toFixed(2),
      },
    });
    return { row, intentId: p.intentId };
  });
  if (terminal.includes(row.status)) return;
  if (row.refundId) return applyRefund(await client.refunds.retrieve(row.refundId));
  if (Date.now() - row.createdAt.getTime() >= 23 * 3600000)
    throw new ApiError(
      409,
      "Review this unresolved refund in the Stripe Sandbox dashboard before proceeding.",
    );
  try {
    const result = await client.refunds.create(
      {
        payment_intent: intentId,
        amount: row.amount,
        metadata: { paymentId: row.paymentId, requestId: row.id, orderId },
      },
      { idempotencyKey: "pos-refund-" + row.id },
    );
    verify(
      result.payment_intent === intentId &&
        result.amount === row.amount &&
        result.metadata?.requestId === row.id,
    );
    await applyRefund(result);
  } catch (err) {
    if (err instanceof Stripe.errors.StripeInvalidRequestError && err.statusCode === 400) {
      await prisma.stripeRefund.updateMany({
        where: { id: row.id, status: "requesting" },
        data: { status: "failed" },
      });
      throw new ApiError(409, "Stripe declined this refund. Review the sandbox transaction.");
    }
    throw new ApiError(503, "Refund outcome uncertain. Refresh and retry the same request.");
  }
}
