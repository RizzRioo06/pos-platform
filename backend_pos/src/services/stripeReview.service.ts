import type { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { reconcile, refundSummary, stripeClient, verify } from "./stripeCheckout.service";
import { reconcileRefunds } from "./stripeRefund.service";

const pageSize = 10;

// Select orders, not attempts. A cancelled session followed by a successful
// retry is one bill, even when the administrator searches by the older ID.
export async function listStripeReviews(input: {
  filter: "unresolved" | "refunds" | "all";
  search: string;
  page: number;
}) {
  stripeClient();
  const { filter, search, page } = input;
  const attempt: Prisma.StripePaymentWhereInput =
    filter === "unresolved"
      ? {
          OR: [
            { activeOrderId: { not: null } },
            { refunds: { some: { status: { notIn: ["succeeded", "failed", "canceled"] } } } },
          ],
        }
      : filter === "refunds"
        ? { refunds: { some: {} } }
        : {};
  const orders = await prisma.order.findMany({
    where: {
      stripePayments: { some: attempt },
      ...(search && {
        OR: [
          { orderNumber: { equals: search, mode: "insensitive" } },
          {
            stripePayments: {
              some: {
                OR: [
                  { sessionId: search },
                  { intentId: search },
                  { chargeId: search },
                  { refunds: { some: { refundId: search } } },
                ],
              },
            },
          },
        ],
      }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    skip: (page - 1) * pageSize,
    select: {
      id: true,
      orderNumber: true,
      paymentStatus: true,
      paymentMethod: true,
      stripePayments: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: {
          id: true,
          status: true,
          method:true,
          amount: true,
          createdAt: true,
          paidAt: true,
          activeOrderId: true,
          sessionId: true,
          refunds: { select: { amount: true, status: true, updatedAt: true } },
        },
      },
    },
  });
  return {
    hasMore: orders.length > pageSize,
    rows: orders.slice(0, pageSize).map((order) => {
      const p = order.stripePayments[0]!;
      const staffPaid = order.paymentStatus === "PAID" && !p.paidAt;
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        attemptId: p.id,
        createdAt: p.createdAt,
        status: p.status,
        amount: p.amount,
        method: p.method??order.paymentMethod,
        staffPaid,
        active: Boolean(p.activeOrderId),
        canCheck: Boolean(p.paidAt || (p.activeOrderId && p.sessionId)),
        ...refundSummary(p),
      };
    }),
  };
}

export async function checkStripePayment(orderId: string, attemptId: string) {
  stripeClient();
  const attempt = await prisma.stripePayment.findFirst({
    where: { orderId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!attempt || attempt.id !== attemptId || (!attempt.activeOrderId && !attempt.paidAt))
    throw new ApiError(409, "Checkout changed. Refresh the list before checking again.");
  if (!attempt.paidAt) {
    if (!attempt.sessionId)
      throw new ApiError(409, "No saved session. Open the order to recover the original checkout.");
    await reconcile(attempt);
  }
  const saved = await prisma.stripePayment.findUniqueOrThrow({ where: { id: attemptId } });
  if (saved.paidAt) {
    verify(saved.intentId && saved.chargeId);
    await reconcileRefunds(saved.intentId, saved.chargeId);
  }
}
