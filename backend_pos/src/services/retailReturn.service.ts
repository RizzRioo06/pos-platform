import { visibleCatalogItems } from "./catalogAvailability";
import { reconcileAwards } from "./loyaltyLedger";
import { syncDailyMenuAvailability } from "./dailyMenu.service";
import { recordMovement } from "./stockMovement";
import { latestUnitCost } from "./retailCost.service";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { orderInclude } from "./order.service";
import { lockShopOrders } from "./orderLock";
import { recordAuditEvent } from "./auditLog.service";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";
import { emitMenuUpdated, emitOrderUpdated } from "../socket";

export const returnRequest = z.strictObject({
  itemId: z.string().uuid(),
  quantity: z.number().int().positive(),
  expectedReturned: z.number().int().nonnegative(),
  restock: z.boolean(),
  replacementSku: z.string().trim().min(1).max(64).toUpperCase().nullable(),
});

// A return is a separate adjustment. Never rewrite the original payment or receipt.
export async function recordRetailReturn(
  orderId: string,
  input: z.infer<typeof returnRequest>,
  actorId: string,
) {
  const result = await prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const line = await tx.orderItem.findFirst({
      where: { id: input.itemId, orderId },
      include: {
        order: { select: { paymentStatus: true, status: true, orderNumber: true } },
        menuItem: true,
        returns: true,
      },
    });
    if (
      !line ||
      !line.menuItem ||
      !line.soldSku ||
      !line.trackedAtSale ||
      line.sendToKitchen ||
      line.status !== "ACTIVE" ||
      line.order.paymentStatus !== "PAID" ||
      line.order.status === "CANCELLED"
    )
      throw new ApiError(409, "Select a paid, stock-tracked retail sale.");
    if (await tx.stripePayment.findFirst({ where: { orderId, paidAt: { not: null } } }))
      throw new ApiError(409, "Use the Stripe refund action for this online payment.");
    const previous = line.returns.reduce((total, row) => total + row.quantity, 0);
    if (previous !== input.expectedReturned || previous + input.quantity > line.quantity)
      throw new ApiError(
        409,
        "Returned quantity changed. Reload the sale and check the remaining units.",
      );
    const source = line.menuItem;
    const originalUnit = line.lineTotal.plus(line.discountAmount).div(line.quantity);
    let replacementCost = null;
    if (input.replacementSku) {
      const target = await tx.menuItem.findFirst({
        where: { sku: input.replacementSku, ...visibleCatalogItems() },
      });
      if (
        !target ||
        target.id === source.id ||
        !target.isAvailable ||
        target.sendToKitchen ||
        !source.productCode ||
        source.sku !== line.soldSku ||
        target.productCode !== source.productCode ||
        !target.price.equals(originalUnit) ||
        target.stock === null ||
        !target.hasStockTracking
      )
        throw new ApiError(
          409,
          "Choose another available variant of the same product at the same price.",
        );
      replacementCost = await latestUnitCost(tx, target.id, target.sku);
      const changed = await tx.menuItem.updateMany({
        where: { id: target.id, stock: { gte: input.quantity } },
        data: { stock: { decrement: input.quantity } },
      });
      if (!changed.count) throw new ApiError(409, "Insufficient replacement stock.");
      if (target.stock === input.quantity) await syncDailyMenuAvailability(tx, target, false);
      await recordMovement(tx, target, {
        kind: "EXCHANGE",
        before: target.stock,
        after: target.stock - input.quantity,
        actorId,
        reference: line.order.orderNumber,
      });
      await tx.menuItem.updateMany({
        where: { id: target.id, stock: 0 },
        data: { isAvailable: false },
      });
    }
    if (input.restock) {
      if (
        !source.hasStockTracking ||
        source.stock === null ||
        source.sku !== line.soldSku ||
        !source.isActive
      )
        throw new ApiError(409, "The original SKU cannot be restocked. Review its catalog entry.");
      if (source.stock > 2147483647 - input.quantity)
        throw new ApiError(409, "Not enough stock capacity to restore the return.");
      if (source.stock === 0) await syncDailyMenuAvailability(tx, source, true);
      await recordMovement(tx, source, {
        kind: "RETURN",
        before: source.stock,
        after: source.stock + input.quantity,
        actorId,
        reference: line.order.orderNumber,
      });
      await tx.menuItem.update({
        where: { id: source.id },
        data: {
          stock: { increment: input.quantity },
          ...(source.stock === 0 ? { isAvailable: true } : {}),
        },
      });
    }
    // Cumulative rounding keeps the final refund equal to the discounted line total.
    const through = (n: number) => line.lineTotal.times(n).div(line.quantity).toDecimalPlaces(2);
    const refund = input.replacementSku
      ? 0
      : through(previous + input.quantity).minus(through(previous));
    const row = await tx.retailReturn.create({
      data: {
        id: randomUUID(),
        orderItemId: line.id,
        actorId,
        quantity: input.quantity,
        restocked: input.restock,
        replacementSku: input.replacementSku,
        replacementCost,
        refund,
      },
    });
    if (row.refund.gt(0)) await reconcileAwards(tx, [orderId], actorId);
    await recordAuditEvent(tx, actorId, line.id, {
      entityType: "OrderItem",
      action: row.replacementSku ? "EXCHANGED" : "RETURNED",
      details: {
        returnId: row.id,
        quantity: row.quantity,
        refund: row.refund.toFixed(2),
        restocked: row.restocked,
        replacementSku: row.replacementSku,
      },
    });
    // Advance the order revision so other registers can merge the new return.
    const order = await tx.order.update({
      where: { id: orderId },
      data: { updatedAt: new Date() },
      include: orderInclude,
    });
    return { row, order };
  });
  await invalidateRestaurantMenuCaches();
  try {
    emitMenuUpdated();
    emitOrderUpdated(result.order);
  } catch {
    /* Polling recovers missed updates. */
  }
  return result.row;
}
