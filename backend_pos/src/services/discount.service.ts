import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { money } from "../validators/money";
import { shopDateLabel } from "../utils/shopCalendar";
import { ApiError } from "../utils/errors";
import { emitOrderUpdated } from "../socket";
import { assertNoCheckout, lockShopOrders } from "./orderLock";
import {
  getPaymentGroupWhere,
  getOrderGroupPaymentReview,
  pricingVersion,
} from "./payment.service";
import { recordAuditEvent } from "./auditLog.service";
import { allocateDiscount } from "./discountCalculation";

const rule = z
  .strictObject({ kind: z.enum(["PERCENT", "FIXED", "UNIT_PRICE"]), value: money.positive() })
  .refine((v) => v.kind !== "PERCENT" || v.value < 100, "Percentage must be less than 100.");
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u);
export const promotionInput = z
  .strictObject({ name: label, rule, startsOn: z.iso.date(), endsOn: z.iso.date() })
  .refine((v) => v.startsOn <= v.endsOn, "End date must be on or after start date.");
export const adjustmentInput = z.strictObject({
  version: z.string().length(64),
  itemId: z.string().uuid().nullable(),
  adjustment: z.union([
    z.strictObject({ kind: z.literal("CLEAR"), reason: label }),
    z.strictObject({ kind: z.literal("CUSTOM"), reason: label, rule }),
    z.strictObject({ kind: z.literal("PROMOTION"), promotionId: z.string().uuid() }),
  ]),
});
export async function promotions() {
  const today = shopDateLabel(new Date());
  const offers = await prisma.salesPromotion.findMany({
    where: { disabledAt: null, endsOn: { gte: today } },
    orderBy: [{ startsOn: "asc" }, { name: "asc" }],
  });
  return { today, offers: offers.map((p) => ({ ...p, value: p.value.toNumber() })) };
}
export async function createPromotion(input: z.infer<typeof promotionInput>, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    if (input.endsOn < shopDateLabel(new Date()))
      throw new ApiError(400, "Choose a current or future end date.");
    const { rule, ...fields } = input;
    const p = await tx.salesPromotion.create({ data: { ...fields, ...rule } });
    await recordAuditEvent(tx, actorId, p.id, { entityType: "SalesPromotion", action: "CREATED" });
  });
}
export async function disablePromotion(id: string, actorId: string) {
  await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const disabled = await tx.salesPromotion.updateMany({
      where: { id, disabledAt: null },
      data: { disabledAt: new Date() },
    });
    if (!disabled.count) throw new ApiError(409, "This promotion is no longer available.");
    await recordAuditEvent(tx, actorId, id, { entityType: "SalesPromotion", action: "DISABLED" });
  });
}

export async function adjustBill(
  id: string,
  input: z.infer<typeof adjustmentInput>,
  actorId: string,
  apply: boolean,
) {
  const result = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const anchor = await tx.order.findUnique({ where: { id } });
    if (!anchor || anchor.paymentStatus !== "UNPAID" || anchor.status !== "OPEN")
      throw new ApiError(409, "Select an open unpaid order.", [], {
        code: "PAYMENT_GROUP_CHANGED",
      });
    const orders = await tx.order.findMany({
      where: { ...getPaymentGroupWhere(anchor), paymentStatus: "UNPAID", status: "OPEN" },
      include: { items: { where: { status: "ACTIVE" } } },
    });
    if (pricingVersion(orders) !== input.version)
      throw new ApiError(409, "The bill changed. Refresh and review the adjustment again.", [], {
        code: "PAYMENT_GROUP_CHANGED",
      });
    await assertNoCheckout(
      tx,
      orders.map((o) => o.id),
    );
    const lines = orders
      .flatMap((o) => o.items)
      .filter((i) => !input.itemId || i.id === input.itemId);
    if (!lines.length) throw new ApiError(409, "Choose an active item on this bill.");
    const action = input.adjustment;
    let reason: string;
    let selected: z.infer<typeof rule> | undefined;
    if (action.kind === "PROMOTION") {
      const today = shopDateLabel(new Date());
      const promo = await tx.salesPromotion.findFirst({
        where: {
          id: action.promotionId,
          disabledAt: null,
          startsOn: { lte: today },
          endsOn: { gte: today },
        },
      });
      if (!promo) throw new ApiError(409, "This promotion is no longer active.");
      reason = promo.name;
      selected = rule.parse({ kind: promo.kind, value: promo.value.toNumber() });
    } else {
      reason = action.reason;
      if (action.kind === "CUSTOM") selected = action.rule;
    }
    // Replacement always uses the original base, never a previously reduced price.
    if (!input.itemId && selected?.kind === "UNIT_PRICE")
      throw new ApiError(400, "Choose an item for a promotional price.");
    const shares = selected
      ? allocateDiscount(lines, selected)
      : new Map(lines.map((line) => [line.id, new Prisma.Decimal(0)]));
    let before = new Prisma.Decimal(0),
      after = new Prisma.Decimal(0),
      discounts = new Prisma.Decimal(0);
    const changed: string[] = [];
    for (const order of orders) {
      let subtotal = new Prisma.Decimal(0),
        discount = new Prisma.Decimal(0),
        original = new Prisma.Decimal(0);
      const adjustments: { id: string; from: string; to: string }[] = [];
      for (const line of order.items) {
        const next = shares.get(line.id) ?? line.discountAmount;
        const lineTotal = line.lineTotal.plus(line.discountAmount).minus(next);
        original = original.plus(line.lineTotal);
        subtotal = subtotal.plus(lineTotal);
        discount = discount.plus(next);
        if (next.equals(line.discountAmount)) continue;
        if (line.trackedAtSale && line.soldSku && lineTotal.times(100).lt(line.quantity))
          throw new ApiError(400, "Each retail unit must keep a positive refund value.");
        if (lineTotal.lte(0)) throw new ApiError(400, "A discounted line must remain positive.");
        adjustments.push({
          id: line.id,
          from: line.discountAmount.toFixed(2),
          to: next.toFixed(2),
        });
        if (apply)
          await tx.orderItem.update({
            where: { id: line.id },
            data: { lineTotal, discountAmount: next },
          });
      }
      if (
        !original.equals(order.subtotal) ||
        !original.plus(order.deliveryFee).equals(order.grandTotal)
      )
        throw new ApiError(409, "The saved bill does not match its items. Check this order.");
      const total = subtotal.plus(order.deliveryFee);
      before = before.plus(order.grandTotal);
      after = after.plus(total);
      discounts = discounts.plus(discount);
      if (!adjustments.length) continue;
      changed.push(order.id);
      if (apply) {
        await tx.order.update({
          where: { id: order.id },
          data: { subtotal, grandTotal: total, discountAmount: discount },
        });
        await recordAuditEvent(tx, actorId, order.id, {
          entityType: "Order",
          action: selected ? "DISCOUNT_APPLIED" : "DISCOUNT_REMOVED",
          details: {
            reason,
            adjustments,
            kind: selected?.kind ?? "CLEAR",
            value: selected?.value ?? 0,
            promotionId: action.kind === "PROMOTION" ? action.promotionId : null,
            from: order.grandTotal.toFixed(2),
            to: total.toFixed(2),
          },
        });
      }
    }
    if (!changed.length) throw new ApiError(400, "This adjustment does not change the bill.");
    return {
      before: before.toNumber(),
      after: after.toNumber(),
      discount: discounts.toNumber(),
      changed,
    };
  });
  if (!apply) return result;
  const review = await getOrderGroupPaymentReview(id);
  for (const order of review.orders) {
    if (result.changed.includes(order.id)) {
      try {
        emitOrderUpdated(order);
      } catch {
        /* REST refresh remains available. */
      }
    }
  }
  return review;
}
