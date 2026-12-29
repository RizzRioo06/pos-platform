import { captureCosts, type CostEvent } from "./costSnapshot.service";
import { syncDailyMenuAvailability } from "./dailyMenu.service";
import { MovementKind, type Prisma } from "@prisma/client";
import { recordMovement } from "./stockMovement";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/errors";
import { emitMenuUpdated } from "../socket";
import { stockReceiptSchema } from "../validators/menu.validator";
import { invalidateRestaurantMenuCaches } from "./customerMenuCache.service";
import { lockShopOrders } from "./orderLock";

const adjustmentKinds = ["COUNT", "DAMAGE", "LOSS"] as const;
const units = z.number().int().min(0).max(2147483647);
export const adjustmentSchema = z.strictObject({
  reference: stockReceiptSchema.shape.reference,
  kind: z.enum(adjustmentKinds),
  lines: z
    .array(
      z.strictObject({
        menuItemId: z.string().uuid(),
        sku: stockReceiptSchema.shape.sku,
        quantity: units,
        expectedStock: units,
        expectedUpdatedAt: z.string().datetime(),
      }),
    )
    .min(1)
    .max(100),
});
export const movementQuery = z.strictObject({
  kind: z.nativeEnum(MovementKind).optional(),
  itemId: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  beforeId: z.coerce.number().int().positive().max(2147483647).optional(),
});

export async function notifyStockChange() {
  await invalidateRestaurantMenuCaches();
  try {
    emitMenuUpdated();
  } catch {
    /* The database remains authoritative on refresh. */
  }
}

export async function listTrackedProducts(db: Prisma.TransactionClient = prisma, ids?: string[]) {
  const rows = await db.menuItem.findMany({
    where: {
      ...(ids ? { id: { in: ids } } : {}),
      isActive: true,
      hasStockTracking: true,
      stock: { not: null },
    },
    select: {
      id: true,
      nameEn: true,
      nameMy: true,
      nameTh: true,
      sku: true,
      barcode: true,
      stock: true,
      initialStock: true,
      updatedAt: true,
      isAvailable: true,
      category: { select: { nameEn: true } },
      purchaseLines: {
        where: {
          purchaseOrder: { closedAt: null },
          received: { lt: prisma.purchaseLine.fields.quantity },
        },
        select: { quantity: true, received: true, sku: true },
      },
    },
    orderBy: [{ nameEn: "asc" }, { id: "asc" }],
  });
  // Only deliveries that can still be received against this exact SKU count as incoming.
  return rows.map(({ purchaseLines, ...item }) => ({
    ...item,
    onOrder: purchaseLines.reduce(
      (sum, line) => (line.sku === item.sku ? sum + line.quantity - line.received : sum),
      0,
    ),
  }));
}

export async function listMovements(filters: z.infer<typeof movementQuery>) {
  const search = { contains: filters.q ?? "", mode: "insensitive" as const };
  const rows = await prisma.productMovement.findMany({
    where: {
      ...(filters.itemId ? { menuItemId: filters.itemId } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.beforeId ? { id: { lt: filters.beforeId } } : {}),
      ...(filters.q ? { OR: [{ itemName: search }, { sku: search }, { reference: search }] } : {}),
    },
    orderBy: { id: "desc" },
    take: 51,
  });
  const actorIds = Array.from(
    new Set(
      rows.flatMap((row) =>
        row.actorId && z.string().uuid().safeParse(row.actorId).success ? [row.actorId] : [],
      ),
    ),
  );
  const users = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(users.map((user) => [user.id, user.name]));
  return {
    rows: rows.slice(0, 50).map(({ actorId, ...row }) => ({
      ...row,
      actor: actorId
        ? (names.get(actorId) ?? "Former staff")
        : row.kind === "SALE"
          ? "Customer"
          : "System",
    })),
    next: rows.length > 50 ? rows[49]!.id : null,
  };
}

type Adjustment = z.infer<typeof adjustmentSchema>;
export async function adjustProducts(input: Adjustment, actorId: string) {
  const ids = input.lines.map((line) => line.menuItemId);
  if (new Set(ids).size !== ids.length) throw new ApiError(400, "Count each item only once.");
  if (input.kind !== "COUNT" && input.lines.some((l) => l.quantity < 1))
    throw new ApiError(400, "Enter a positive number of damaged or lost units.");

  const result = await prisma.$transaction(
    async (tx) => {
      await lockShopOrders(tx);
      const previous = await tx.productMovement.findMany({
        where: { kind: { in: [...adjustmentKinds] }, reference: input.reference },
      });
      if (previous.length) {
        const same =
          previous.length === input.lines.length &&
          input.lines.every((line) => {
            const old = previous.find((row) => row.menuItemId === line.menuItemId);
            return (
              old &&
              old.kind === input.kind &&
              old.sku === line.sku &&
              old.before === line.expectedStock &&
              old.after ===
                (input.kind === "COUNT" ? line.quantity : line.expectedStock - line.quantity)
            );
          });
        if (!same)
          throw new ApiError(
            409,
            "This reference was already used. Check movement history before posting another adjustment.",
          );
        return { duplicate: true, count: previous.length };
      }
      const products = await tx.menuItem.findMany({ where: { id: { in: ids } } });
      const byId = new Map(products.map((item) => [item.id, item]));
      const changes = input.lines.map((line) => {
        const item = byId.get(line.menuItemId);
        if (
          !item?.isActive ||
          !item.hasStockTracking ||
          item.stock === null ||
          item.sku !== line.sku ||
          item.stock !== line.expectedStock ||
          item.updatedAt.toISOString() !== line.expectedUpdatedAt
        ) {
          throw new ApiError(
            409,
            "An item changed while you were counting. Refresh and recount before posting.",
            [],
            { code: "COUNT_CHANGED", details: { menuItemId: line.menuItemId } },
          );
        }
        const after = input.kind === "COUNT" ? line.quantity : item.stock - line.quantity;
        if (after < 0) throw new ApiError(409, "Damaged or lost units exceed available stock.");
        return { item, before: item.stock, after };
      });
      const costs: CostEvent[] = [];
      for (const { item, before, after } of changes) {
        if (after !== before) {
          const isAvailable = after === 0 ? false : before === 0 ? true : item.isAvailable;
          const saved = await tx.menuItem.updateMany({
            where: {
              id: item.id,
              stock: before,
              updatedAt: item.updatedAt,
              isActive: true,
              hasStockTracking: true,
            },
            data: { stock: after, isAvailable },
          });
          if (!saved.count)
            throw new ApiError(409, "Stock changed while counting. Refresh and recount.");
          if (item.isAvailable !== isAvailable)
            await syncDailyMenuAvailability(tx, item, isAvailable);
        }
        // An unchanged count is evidence of a completed physical check.
        const movement = await recordMovement(tx, item, {
          before,
          after,
          kind: input.kind,
          actorId,
          reference: input.reference,
        });
        if (input.kind !== "COUNT")
          costs.push({
            source: { movementId: movement.id },
            menuItemId: item.id,
            quantity: before - after,
            kitchen: item.sendToKitchen,
          });
      }
      await captureCosts(tx, costs);
      return { duplicate: false, count: changes.length };
    },
    { timeout: 15000 },
  );
  if (!result.duplicate) await notifyStockChange();
  return result;
}
