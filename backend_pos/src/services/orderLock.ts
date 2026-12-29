import { ApiError } from "../utils/errors";
import type { Prisma } from "@prisma/client";

// One database per shop. Acquire this before reading a mutable bill or taking row locks.
// A new order can join a table/session without touching any of its existing rows.
export const lockShopOrders = (tx: Prisma.TransactionClient) =>
  tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(1950448126)`;

// Call only while holding lockShopOrders. A decline can leave Checkout open for another card.
export async function assertNoCheckout(tx: Prisma.TransactionClient, ids: string[]) {
  if (
    await tx.order.findFirst({
      where: { id: { in: ids }, splitBillId: { not: null }, paymentStatus: "UNPAID" },
      select: { id: true },
    })
  )
    throw new ApiError(
      409,
      "Continue the split payment or return the collected amounts before changing this bill.",
      [],
      { code: "PAYMENT_GROUP_CHANGED" },
    );
  await assertNoStripeCheckout(tx, ids);
}

export async function assertNoStripeCheckout(tx: Prisma.TransactionClient, ids: string[]) {
  if (
    await tx.stripePayment.findFirst({
      where: { activeOrderId: { in: ids } },
      select: { id: true },
    })
  )
    throw new ApiError(
      409,
      "Stripe Checkout is active. Finish or cancel it before changing or collecting this bill.",
      [],
      { code: "CHECKOUT_ACTIVE" },
    );
}
