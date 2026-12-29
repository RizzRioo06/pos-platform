import { listTrackedProducts } from "./productStock.service";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { money } from "../validators/money";
import { stockReceiptSchema } from "../validators/menu.validator";
import { recordAuditEvent } from "./auditLog.service";
import { lockShopOrders } from "./orderLock";

const { quantity, reference, sku } = stockReceiptSchema.shape;
export const purchaseSchema = z.strictObject({
  supplierId: z.string().uuid(),
  reference,
  lines: z
    .array(
      z.strictObject({
        menuItemId: z.string().uuid(),
        sku,
        quantity,
        unitCost: money,
        // Optional for older clients and independently entered purchases.
        expected: z
          .strictObject({
            updatedAt: z.iso.datetime(),
            stock: z.int().nonnegative(),
            onOrder: z.int().nonnegative(),
            initialStock: z.int().nonnegative().nullable(),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(100),
});
export const deliverySchema = z.strictObject({
  reference,
  quantity,
  expectedReceived: z.number().int().nonnegative(),
});
export type PurchaseDelivery = z.infer<typeof deliverySchema> & { lineId: string };
const include = {
  lines: {
    orderBy: { itemName: "asc" },
    include: {
      receipts: {
        select: { reference: true, quantity: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  },
} as const;
type Order = Prisma.PurchaseOrderGetPayload<{ include: typeof include }>;
function present(order: Order) {
  const total = order.lines.reduce(
    (sum, line) => sum.plus(line.unitCost.times(line.quantity)),
    new Prisma.Decimal(0),
  );
  const complete = order.lines.every((line) => line.received === line.quantity);
  const status = order.closedAt
    ? "CLOSED"
    : complete
      ? "RECEIVED"
      : order.lines.some((line) => line.received > 0)
        ? "PARTIAL"
        : "OPEN";
  return { ...order, total: total.toFixed(2), status };
}

export async function listPurchases(cursor?: string) {
  const orders = await prisma.purchaseOrder.findMany({
    include,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: 26,
  });
  return {
    orders: orders.slice(0, 25).map(present),
    nextCursor: orders.length > 25 ? orders[24]!.id : null,
  };
}

export async function createPurchase(input: z.infer<typeof purchaseSchema>, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    if (await tx.purchaseOrder.findUnique({ where: { reference: input.reference } }))
      throw new ApiError(409, "Purchase number already exists. Review existing orders.");
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier?.isActive) throw new ApiError(409, "Choose an active supplier.");
    const ids = input.lines.map((line) => line.menuItemId);
    if (new Set(ids).size !== ids.length)
      throw new ApiError(400, "Combine quantities for the same product.");
    const products = await listTrackedProducts(tx, ids);
    const lines = input.lines.map(({ expected, ...line }) => {
      const item = products.find((row) => row.id === line.menuItemId);
      if (!item || item.sku !== line.sku)
        throw new ApiError(409, "A product changed or no longer tracks stock. Reload the catalog.");
      if (
        expected &&
        (item.updatedAt.toISOString() !== expected.updatedAt ||
          item.stock !== expected.stock ||
          item.initialStock !== expected.initialStock ||
          item.onOrder !== expected.onOrder)
      )
        throw new ApiError(
          409,
          "Stock or incoming deliveries changed for " +
            item.nameEn +
            ". Refresh stock planning before ordering.",
          [],
          { code: "REPLENISHMENT_CHANGED" },
        );
      return { ...line, itemName: item.nameEn };
    });
    const order = await tx.purchaseOrder.create({
      data: {
        reference: input.reference,
        supplierId: supplier.id,
        supplierName: supplier.name,
        actorId,
        lines: { create: lines },
      },
      include,
    });
    await recordAuditEvent(tx, actorId, order.id, {
      entityType: "PurchaseOrder",
      action: "CREATED",
    });
    return present(order);
  });
}

export async function closePurchase(id: string, expectedReceived: number, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await lockShopOrders(tx);
    const order = await tx.purchaseOrder.findUnique({ where: { id }, include });
    if (!order) throw new ApiError(404, "Purchase order not found.");
    if (order.closedAt) return present(order);
    if (
      order.lines.every((line) => line.received === line.quantity) ||
      order.lines.reduce((sum, line) => sum + line.received, 0) !== expectedReceived
    )
      throw new ApiError(409, "Delivery quantities changed. Refresh before closing.");
    const updated = await tx.purchaseOrder.update({
      where: { id },
      data: { closedAt: new Date() },
      include,
    });
    await recordAuditEvent(tx, actorId, id, { entityType: "PurchaseOrder", action: "CLOSED" });
    return present(updated);
  });
}
