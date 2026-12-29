import { awardOrders } from "./loyaltyLedger";
import { SETTLEMENT_CURRENCY } from "../config/shopDefaults";
import Stripe from "stripe";
import { Prisma, type StripePayment } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { emitPaymentConfirmed } from "../socket";
import { onlineBalance, settleSplit, baht } from "./splitLedger";
import { lockShopOrders } from "./orderLock";
import { recordAuditEvent } from "./auditLog.service";

// No API calls inside database transactions. Stripe idempotency keys come from durable rows.
const sandboxClient = env.stripe
  ? new Stripe(env.stripe.secret, { timeout: 10000, maxNetworkRetries: 1 })
  : null;
export function stripeClient() {
  if (!sandboxClient) throw new ApiError(404, "Sandbox checkout is disabled.");
  return sandboxClient;
}
export function verify(condition: unknown): asserts condition {
  if (!condition)
    throw new ApiError(
      409,
      "Stripe transaction did not match the saved payment. Review before retrying.",
    );
}
export const satang = (total: Prisma.Decimal) => total.times(100).toNumber();
type Tx = Prisma.TransactionClient;
type Session = Stripe.Checkout.Session;
export type Receipt = Pick<Stripe.Event, "id" | "type">;
export async function claimEvent(tx: Tx, event?: Receipt) {
  if (!event) return true;
  return (
    (
      await tx.stripeWebhookEvent.createMany({
        data: [{ id: event.id, type: event.type }],
        skipDuplicates: true,
      })
    ).count === 1
  );
}
const matches = (metadata: Stripe.Metadata | null, p: StripePayment) =>
  metadata?.orderId === p.orderId && metadata.paymentId === p.id;
// Integers in satang. Minimum of 1,000 satang, with up to eight amount digits.
const supportedAmount = (amount: number) =>
  Number.isSafeInteger(amount) && amount >= 1_000 && amount <= 99_999_999;

function checkSession(p: StripePayment, s: Session) {
  verify(
    !s.livemode &&
      s.mode === "payment" &&
      s.id.startsWith("cs_test_") &&
      (!p.sessionId || p.sessionId === s.id) &&
      s.client_reference_id === p.orderId &&
      matches(s.metadata, p) &&
      s.amount_total === p.amount &&
      s.currency === p.currency,
  );
}
async function reserve(orderId: string, expectedAmount: number) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    const lines = await tx.orderItem.findMany({
      where: { orderId, status: "ACTIVE" },
      select: { lineTotal: true, trackedAtSale: true, sendToKitchen: true, soldSku: true },
    });
    const subtotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Prisma.Decimal(0));
    const amount = await onlineBalance(tx, order);
    if (lines.some((line) => line.trackedAtSale && !line.sendToKitchen && line.soldSku))
      throw new ApiError(409, "Please pay staff for retail items with stock returns.");
    if (
      order.status === "CANCELLED" ||
      order.paymentStatus !== "UNPAID" ||
      amount !== expectedAmount
    )
      throw new ApiError(409, "This bill changed. Check the current total before paying.");
    if (
      !supportedAmount(amount) ||
      !subtotal.equals(order.subtotal) ||
      !subtotal.plus(order.deliveryFee).equals(order.grandTotal)
    )
      throw new ApiError(409, "This total is unavailable for online payment. Please pay staff.");
    const active = await tx.stripePayment.findUnique({ where: { activeOrderId: orderId } });
    if (active) {
      verify(active.amount === amount);
      return active;
    }
    if (order.status !== "OPEN") throw new ApiError(409, "This order is closed.");
    return tx.stripePayment.create({
      data: {
        orderId,
        activeOrderId: orderId,
        amount,
        promptPay: env.stripe!.promptPay,
        expiresAt: new Date(Date.now() + 40 * 60_000),
      },
    });
  });
}
async function createSession(p: StripePayment) {
  const client = stripeClient();
  const page = env.PUBLIC_BASE_URL + "/customer/order/success/" + p.orderId;
  const metadata = { orderId: p.orderId, paymentId: p.id };
  try {
    const session = await client.checkout.sessions.create(
      {
        mode: "payment",
        adaptive_pricing: { enabled: false },
        client_reference_id: p.orderId,
        metadata,
        payment_intent_data: { metadata },
        allowed_payment_method_types: p.promptPay ? ["card", "promptpay"] : ["card"],
        expires_at: Math.floor(p.expiresAt.getTime() / 1000),
        success_url: page + "?checkout=return&attempt=" + p.id,
        cancel_url: page + "?checkout=cancel&attempt=" + p.id,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: p.currency,
              unit_amount: p.amount,
              product_data: { name: "Sandbox order " + p.orderId.slice(0, 8) },
            },
          },
        ],
      },
      { idempotencyKey: "pos-checkout-" + p.id },
    );
    checkSession(p, session);
    await prisma.stripePayment.updateMany({
      where: { id: p.id, status: "CREATING" },
      data: {
        sessionId: session.id,
        status: "OPEN",
      },
    });
    return session.id;
  } catch (error) {
    // A timeout is ambiguous. Keep the slot so retry sends exactly the same request.
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.statusCode === 400) {
      await prisma.stripePayment.updateMany({
        where: { id: p.id, status: "CREATING" },
        data: { activeOrderId: null, status: "FAILED", failureCode: "checkout_unavailable" },
      });
      throw new ApiError(
        409,
        "Checkout unavailable. Check the sandbox payment methods or pay staff.",
      );
    }
    throw new ApiError(503, "Could not start Checkout. Retry this payment to check its status.");
  }
}

// Checkout and the PaymentIntent can advance at different times. A processing
// or already successful intent must never unlock another tender while they converge.
function awaitingConfirmation(s: Session) {
  const intent = s.payment_intent;
  return (
    typeof intent === "object" &&
    intent !== null &&
    ["processing", "succeeded", "requires_capture"].includes(intent.status)
  );
}

async function applySession(p: StripePayment, s: Session, event?: Receipt, cancel = false) {
  checkSession(p, s);
  const intent = s.payment_intent;
  verify(typeof intent !== "string");
  if (intent)
    verify(
      !intent.livemode &&
        matches(intent.metadata, p) &&
        intent.amount === p.amount &&
        intent.currency === p.currency &&
        (!p.intentId || p.intentId === intent.id),
    );
  const paid = s.payment_status === "paid";
  if (paid) verify(!p.intentId || intent?.id === p.intentId);
  const charge = intent?.latest_charge;
  const method = charge && typeof charge !== "string" ? charge.payment_method_details?.type : null;
  if (paid)
    verify(
      s.status === "complete" &&
        intent?.status === "succeeded" &&
        intent.amount_received === p.amount &&
        charge &&
        typeof charge !== "string" &&
        charge.paid &&
        !charge.livemode &&
        charge.amount === p.amount &&
        charge.currency === p.currency &&
        charge.payment_intent === intent.id &&
        (method === "card" || (p.promptPay && method === "promptpay")),
    );
  const result = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    if (!(await claimEvent(tx, event))) return;
    const current = await tx.stripePayment.findUniqueOrThrow({ where: { id: p.id } });
    if (current.paidAt) return;
    if (!current.activeOrderId) {
      verify(!paid);
      return;
    }
    verify(
      (!current.sessionId || current.sessionId === s.id) &&
        (!current.intentId || !intent || current.intentId === intent.id),
    );
    const refs = { sessionId: s.id, intentId: intent?.id ?? current.intentId };
    if (!paid) {
      const processing = awaitingConfirmation(s);
      const expired = s.status === "expired" && !processing;
      const failed =
        intent?.status === "requires_payment_method" && Boolean(intent.last_payment_error);
      const terminal =
        !processing &&
        s.status === "complete" &&
        (failed ||
          intent?.status === "canceled" ||
          event?.type === "checkout.session.async_payment_failed");
      const status = processing
        ? "PENDING"
        : expired
          ? cancel
            ? "CANCELLED"
            : "EXPIRED"
          : terminal || failed
            ? "FAILED"
            : s.status === "open"
              ? "OPEN"
              : "PENDING";
      // Older in-flight reads must not reopen a session that moved to processing.
      if (
        current.status === "PENDING" &&
        s.status === "open" &&
        !processing &&
        !(failed && p.status === "PENDING")
      )
        return;
      await tx.stripePayment.update({
        where: { id: p.id },
        data: {
          ...refs,
          status,
          activeOrderId: expired || terminal ? null : p.orderId,
          failureCode: failed
            ? (intent?.last_payment_error?.decline_code ??
              intent?.last_payment_error?.code ??
              "declined")
            : null,
        },
      });
      return;
    }
    verify(intent && charge && typeof charge !== "string");
    const order = await tx.order.findUniqueOrThrow({ where: { id: p.orderId } });
    verify(
      order.paymentStatus === "UNPAID" &&
        order.status !== "CANCELLED" &&
        (await onlineBalance(tx, order)) === p.amount,
    );
    const paymentMethod = method === "card" ? "CARD" : "PROMPTPAY";
    const paidAt = new Date(charge.created * 1000);
    await tx.stripePayment.update({
      where: { id: p.id },
      data: {
        ...refs,
        chargeId: charge.id,
        method: paymentMethod,
        status: "PAID",
        activeOrderId: null,
        paidAt,
        failureCode: null,
      },
    });
    if (order.splitBillId) {
      const billId = order.splitBillId;
      const position = (await tx.splitTender.count({ where: { billId } })) + 1;
      await tx.splitTender.create({
        data: {
          requestId: p.id,
          orderId: p.orderId,
          billId,
          position,
          mode: "STRIPE",
          method: paymentMethod,
          stripePaymentId: p.id,
          amount: baht(p.amount),
          received: baht(p.amount),
        },
      });
      const result = await settleSplit(tx, billId, paidAt);
      return { ...result.orders[0]!, stripePayments: [{ status: "PAID", activeOrderId: null }] };
    }
    const settled = await tx.order.update({
      where: { id: p.orderId },
      data: {
        paymentId: p.id,
        paymentMethod,
        paymentStatus: "PAID",
        paidAt,
        changeAmount: 0,
        paymentNote: "Stripe Sandbox",
        receivedAmount: null,
      },
      select: {
        id: true,
        tableId: true,
        paymentId: true,
        paymentMethod: true,
        paymentStatus: true,
        paidAt: true,
        paymentNote: true,
        stripePayments: {
          select: { status: true, activeOrderId: true },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });
    await awardOrders(tx, [p.orderId]);
    await recordAuditEvent(tx, undefined, p.id, {
      entityType: "Payment",
      action: "CONFIRMED",
      details: { orderIds: [p.orderId], method: paymentMethod, total: order.grandTotal.toFixed(2) },
    });
    return settled;
  });
  if (result) {
    try {
      emitPaymentConfirmed({ orderIds: [p.orderId], orders: [result] });
    } catch {
      /* REST is authoritative */
    }
  }
}

// Re-read Stripe instead of applying possibly stale or out-of-order snapshots.
export async function reconcile(p: StripePayment, event?: Receipt, cancel = false) {
  const client = stripeClient();
  const id = p.sessionId ?? (await createSession(p));
  const read = async () => {
    const session = await client.checkout.sessions.retrieve(id, {
      expand: ["payment_intent.latest_charge"],
    });
    checkSession(p, session);
    verify(session.id === id);
    // Stripe may omit the intent from an incomplete session on a decline.
    if (!session.payment_intent && p.intentId) {
      session.payment_intent = await client.paymentIntents.retrieve(p.intentId);
    }
    return session;
  };
  let s = await read();
  if (cancel && s.status === "open" && !awaitingConfirmation(s)) {
    try {
      await client.checkout.sessions.expire(id);
    } catch {
      /* payment may have won */
    }
    s = await read();
    if (s.status === "open" && !awaitingConfirmation(s))
      throw new ApiError(409, "Checkout is still open. Retry cancellation.");
  }
  await applySession(p, s, event, cancel);
  return s;
}
export async function beginCheckout(orderId: string, expectedAmount: number) {
  const p = await reserve(orderId, expectedAmount);
  const s = await reconcile(p);
  if (s.status !== "open" || awaitingConfirmation(s)) return { url: null };
  const current = await prisma.stripePayment.findUnique({
    where: { activeOrderId: orderId },
    select: { id: true, status: true },
  });
  if (current?.id !== p.id || current.status === "PENDING") return { url: null };
  verify(s.url && new URL(s.url).origin === "https://checkout.stripe.com");
  return { url: s.url };
}

export function refundSummary(payment?: {
  amount: number;
  status: string;
  paidAt: Date | null;
  refunds: { amount: number; status: string; updatedAt: Date }[];
}) {
  const refunds = payment?.refunds ?? [];
  return {
    refundFailed:
      refunds.some(
        (r) =>
          ["failed", "canceled"].includes(r.status) &&
          !refunds.some((later) => later.status === "succeeded" && later.updatedAt > r.updatedAt),
      ) && payment?.status !== "REFUNDED",
    refundable: payment?.paidAt
      ? payment.amount -
        refunds
          .filter((r) => !["failed", "canceled"].includes(r.status))
          .reduce((sum, r) => sum + r.amount, 0)
      : 0,
    refunded: refunds.filter((r) => r.status === "succeeded").reduce((sum, r) => sum + r.amount, 0),
    refundPending: refunds.some((r) => !["succeeded", "failed", "canceled"].includes(r.status)),
  };
}

export async function paymentView(orderId: string, admin = false) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      stripePayments: {
        orderBy: { createdAt: "desc" },
        include: { refunds: { orderBy: { createdAt: "desc" } } },
      },
    },
  });
  const p = order.stripePayments[0];
  const remaining = order.paymentStatus === "UNPAID" ? await onlineBalance(prisma, order) : null;
  const amount = p?.paidAt ? p.amount : (remaining ?? satang(order.grandTotal));
  const eligible =
    (!order.splitBillId || remaining !== null) &&
    supportedAmount(amount) &&
    !(await prisma.orderItem.findFirst({
      where: {
        orderId,
        status: "ACTIVE",
        trackedAtSale: true,
        sendToKitchen: false,
        soldSku: { not: null },
      },
      select: { id: true },
    }));
  return {
    amount,
    ...(order.splitBillId && { split: true, orderTotal: satang(order.grandTotal) }),
    discount: satang(order.discountAmount),
    currency: SETTLEMENT_CURRENCY,
    status:
      order.paymentStatus === "PAID" && !p?.paidAt ? "PAID" : (p?.status ?? order.paymentStatus),
    attemptId: p?.id ?? null,
    method: p?.method ?? order.paymentMethod,
    paidOnline: Boolean(p?.paidAt),
    active: Boolean(p?.activeOrderId),
    enabled: Boolean(env.stripe),
    ...refundSummary(p),
    eligible,
    payable:
      eligible &&
      order.paymentStatus === "UNPAID" &&
      (order.status === "OPEN" || Boolean(p?.activeOrderId)) &&
      p?.status !== "PENDING",
    ...(admin ? { attempts: order.stripePayments } : {}),
  };
}
