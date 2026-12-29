import type { MenuItem, Prisma } from "@prisma/client";
import { ApiError } from "../utils/errors";

export type CatalogFields = Partial<
  Pick<
    MenuItem,
    "sku" | "barcode" | "productCode" | "variantSize" | "variantColor" | "sendToKitchen"
  >
> & { initialStock?: number };

type Product = CatalogFields & {
  nameEn?: string;
  nameMy?: string;
  nameTh?: string;
  hasStockTracking?: boolean;
};
const variantSuffix = (item: Pick<Product, "variantColor" | "variantSize">) =>
  [item.variantColor, item.variantSize].filter(Boolean).join(" / ");

// Every variant has its own item ID. Persist a readable label for older registers,
// receipts and printers which only understand the translated item names.
export async function prepareProduct(
  tx: Prisma.TransactionClient,
  input: Product,
  existing?: MenuItem,
) {
  const fields = productNames(input, existing);
  const item = { ...existing, ...input };
  const codes = [item.sku, item.barcode].filter((value): value is string => !!value);
  if (
    codes.length &&
    (await tx.menuItem.findFirst({
      where: {
        ...(existing ? { id: { not: existing.id } } : {}),
        OR: [{ sku: { in: codes } }, { barcode: { in: codes } }],
      },
      select: { id: true },
    }))
  )
    throw new ApiError(409, "This SKU or barcode is already assigned to another item.");
  return fields;
}

// CSV preview and interactive editing must produce exactly the same sale labels.
export function productNames(input: Product, existing?: MenuItem) {
  const item = { ...existing, ...input };
  const suffix = variantSuffix(item);
  if (
    Boolean(item.productCode) !== Boolean(suffix) ||
    (suffix && (!item.sku || !item.hasStockTracking))
  ) {
    throw new ApiError(
      400,
      "Variants require a product code, SKU, stock tracking and a size or color.",
    );
  }
  const previous = existing && variantSuffix(existing);
  const fields: Partial<Pick<MenuItem, "nameEn" | "nameMy" | "nameTh">> = {};
  for (const key of ["nameEn", "nameMy", "nameTh"] as const) {
    if (existing && previous === suffix && input[key] === undefined) continue;
    let base = (item[key] || item.nameEn || "").trim();
    if (previous && base.endsWith(" · " + previous)) base = base.slice(0, -previous.length - 3);
    if (!base) throw new ApiError(400, "Enter a product name.");
    fields[key] = suffix && !base.endsWith(" · " + suffix) ? base + " · " + suffix : base;
  }
  return fields;
}

export function catalogConflict(error: unknown): never {
  if ((error as { code?: string })?.code === "P2002")
    throw new ApiError(409, "This SKU, barcode or variant already exists.");
  throw error;
}

// Preview and individual edits must agree. Writers hold the same shop lock as
// checkout and receiving. Legacy completed balances can still be reopened.
export async function committedCatalogItems(tx: Prisma.TransactionClient, ids: string[]) {
  const pending = await tx.purchaseLine.findMany({
    where: {
      menuItemId: { in: ids },
      purchaseOrder: { closedAt: null },
      received: { lt: tx.purchaseLine.fields.quantity },
    },
    select: { menuItemId: true },
  });
  const ordered = await tx.orderItem.findMany({
    where: {
      menuItemId: { in: ids },
      status: "ACTIVE",
      order: { OR: [{ status: "OPEN" }, { status: "COMPLETED", paymentStatus: "UNPAID" }] },
    },
    select: { menuItemId: true },
  });
  const blocked = new Set<string>();
  for (const row of [...pending, ...ordered]) if (row.menuItemId) blocked.add(row.menuItemId);
  return blocked;
}
