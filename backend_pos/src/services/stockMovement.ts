import type { MenuItem, MovementKind, Prisma } from "@prisma/client";

type StockItem = Pick<MenuItem, "id" | "sku" | "nameEn">;
type Movement = {
  kind: MovementKind;
  before: number | null;
  after: number | null;
  actorId?: string | undefined;
  reference?: string | null | undefined;
};

// Write inside the stock mutation's transaction. Snapshot labels so later edits
// do not rename historical entries. Unknown or disabled stock is distinct from zero.
export function recordMovement(tx: Prisma.TransactionClient, item: StockItem, change: Movement) {
  return tx.productMovement.create({
    data: {
      menuItemId: item.id,
      itemName: item.nameEn,
      sku: item.sku,
      kind: change.kind,
      before: change.before,
      after: change.after,
      actorId: change.actorId ?? null,
      reference: change.reference ?? null,
    },
    select: { id: true },
  });
}

export async function recordOpeningStock(
  tx: Prisma.TransactionClient,
  item: StockItem & Pick<MenuItem, "hasStockTracking" | "stock">,
  actorId?: string,
) {
  if (item.hasStockTracking && item.stock !== null)
    await recordMovement(tx, item, { kind: "OPENING", before: null, after: item.stock, actorId });
}
