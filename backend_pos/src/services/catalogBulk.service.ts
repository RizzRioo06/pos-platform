import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Prisma, type MenuItem } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { getDemoGeneration } from "../demo/generation";
import { ApiError } from "../utils/errors";
import type { BulkInput, BulkCommit } from "../validators/catalogBulk";
import { recordAuditEvent } from "./auditLog.service";
import { catalogConflict, committedCatalogItems } from "./catalog.service";
import { syncDailyMenuAvailability } from "./dailyMenu.service";
import { lockShopOrders } from "./orderLock";
import { recordMovement } from "./stockMovement";

type Tx = Prisma.TransactionClient;
type Action = BulkInput["action"];
type Patch = Partial<
  Pick<
    MenuItem,
    | "barcode"
    | "categoryId"
    | "price"
    | "isAvailable"
    | "isActive"
    | "sendToKitchen"
    | "stock"
    | "initialStock"
    | "hasStockTracking"
    | "imageUrl"
  >
>;
type Product = MenuItem & { category: { nameEn: string; isActive: boolean } };
const stale = () =>
  new ApiError(409, "The catalog changed. Reload and preview your selection again.");
const variantKey = (item: MenuItem) =>
  JSON.stringify([
    item.productCode,
    item.variantColor?.toLowerCase() ?? "",
    item.variantSize?.toLowerCase() ?? "",
  ]);
const label = (value: boolean, yes: string, no: string) => (value ? yes : no);

// Keep internal scan codes short and distinguishable from retail GTINs.
// A stable starting point makes preview and commit agree without reservations.
// Both active and archived identifiers and earlier rows reserve their values.
function nextBarcode(id: string, reserved: Set<string>) {
  const space = 10_000_000_000;
  const first = createHash("sha256").update(id).digest().readUIntBE(0, 6) % space;
  for (let offset = 0; offset <= reserved.size; offset++) {
    const candidate = "P" + String((first + offset) % space).padStart(10, "0");
    if (!reserved.has(candidate)) {
      reserved.add(candidate);
      return candidate;
    }
  }
  throw new ApiError(409, "Unable to allocate another internal barcode.");
}

function change(
  item: Product,
  action: Action,
  index: number,
  categoryName: string,
  blocked: boolean,
  duplicate: boolean,
  reserved: Set<string>,
) {
  let issue: string | null = null;
  let before = "",
    after = "";
  const patch: Patch = {};
  switch (action.kind) {
    case "price": {
      const delta =
        action.unit === "percent"
          ? item.price.mul(action.value).div(100)
          : new Prisma.Decimal(action.value);
      const price = (
        action.direction === "increase" ? item.price.plus(delta) : item.price.minus(delta)
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (price.lte(0) || price.gt("99999999.99"))
        issue = "The resulting price must be between 0.01 and 99,999,999.99.";
      before = item.price.toFixed(2);
      after = price.toFixed(2);
      if (!item.price.eq(price)) patch.price = price;
      break;
    }
    case "category":
      before = item.category.nameEn;
      after = categoryName;
      if (item.categoryId !== action.categoryId) patch.categoryId = action.categoryId;
      break;
    case "availability":
      before = label(item.isAvailable, "Available", "Unavailable");
      after = label(action.enabled, "Available", "Unavailable");
      if (action.enabled && item.hasStockTracking && !item.stock)
        issue = "Add stock before making this item available.";
      if (item.isAvailable !== action.enabled) patch.isAvailable = action.enabled;
      break;
    case "kitchen":
      before = label(item.sendToKitchen, "Kitchen", "Skip kitchen");
      after = label(action.enabled, "Kitchen", "Skip kitchen");
      if (item.sendToKitchen !== action.enabled) patch.sendToKitchen = action.enabled;
      break;
    case "track":
      before = item.hasStockTracking ? "Tracked · " + item.stock : "Untracked";
      after = before;
      if (!item.hasStockTracking) {
        patch.hasStockTracking = true;
        patch.stock = patch.initialStock = action.stock;
        if (!action.stock) patch.isAvailable = false;
        after = "Tracked · " + action.stock + (!action.stock ? " · Unavailable" : "");
      }
      break;
    case "untrack":
      before = item.hasStockTracking
        ? "Tracked · " + item.stock + " · Target " + (item.initialStock ?? "—")
        : "Untracked";
      after = "Untracked";
      if (item.hasStockTracking) {
        if (item.productCode) issue = "Variants require stock tracking.";
        else if (blocked)
          issue = "Close outstanding purchases and orders before disabling tracking.";
        patch.hasStockTracking = false;
        patch.stock = patch.initialStock = null;
      }
      break;
    case "barcodes":
      before = item.barcode || "No barcode";
      after = item.barcode || nextBarcode(item.id, reserved);
      if (!item.barcode) patch.barcode = after;
      break;
    case "archive":
      before = "Active";
      after = "Archived";
      if (blocked) issue = "Close outstanding purchases and orders before archiving.";
      patch.isActive = false;
      break;
    case "restore":
      before = "Archived";
      after = item.isAvailable ? "Active · Available" : "Active · Unavailable";
      if (!item.category.isActive) issue = "Restore this category first.";
      else if (duplicate) issue = "This size and color already exist in the product group.";
      patch.isActive = true;
      break;
    case "removeImages":
      before = item.imageUrl ? "Current photo" : "No photo";
      after = "No photo";
      if (item.imageUrl) patch.imageUrl = null;
      break;
    case "images":
      before = item.imageUrl ? "Current photo" : "No photo";
      after = action.names[index]!;
      if (
        !item.sku ||
        after.slice(0, after.lastIndexOf(".")).toUpperCase() !== item.sku.toUpperCase()
      )
        issue = "The filename must match the SKU.";
      break;
  }
  const changed = action.kind === "images" || Object.keys(patch).length > 0;
  return {
    item,
    patch,
    row: { id: item.id, name: item.nameEn, sku: item.sku, before, after, issue, changed },
  };
}

async function plan(tx: Tx, input: BulkInput) {
  const { items, action } = input;
  const ids = items.map((i) => i.id);
  const products = await tx.menuItem.findMany({
    where: { id: { in: ids } },
    include: { category: { select: { nameEn: true, isActive: true } } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  let name = "";
  if (action.kind === "category") {
    const category = await tx.category.findFirst({
      where: { id: action.categoryId, isActive: true },
    });
    if (!category)
      throw new ApiError(409, "The destination category is no longer active. Reload the catalog.");
    name = category.nameEn;
  }
  const blocked =
    action.kind === "untrack" || action.kind === "archive"
      ? await committedCatalogItems(tx, ids)
      : new Set<string>();
  const reserved = new Set<string>();
  if (action.kind === "barcodes") {
    const existing = await tx.menuItem.findMany({
      where: {
        OR: [
          { sku: { startsWith: "P", mode: "insensitive" } },
          { barcode: { startsWith: "P", mode: "insensitive" } },
        ],
      },
      select: { sku: true, barcode: true },
    });
    for (const current of existing) {
      if (current.sku) reserved.add(current.sku.toUpperCase());
      if (current.barcode) reserved.add(current.barcode.toUpperCase());
    }
  }
  const variants = new Set<string>();
  if (action.kind === "restore") {
    const codes = products.flatMap((p) => (p.productCode ? [p.productCode] : []));
    const active = await tx.menuItem.findMany({
      where: { productCode: { in: codes }, isActive: true },
    });
    for (const current of active) variants.add(variantKey(current));
  }
  const entries = items.map(({ id, updatedAt }, i) => {
    const item = byId.get(id);
    if (
      !item ||
      item.updatedAt.toISOString() !== updatedAt ||
      item.isActive === (action.kind === "restore")
    )
      throw stale();
    const duplicate = !!item.productCode && variants.has(variantKey(item));
    if (item.productCode) variants.add(variantKey(item));
    return change(item, action, i, name, blocked.has(id), duplicate, reserved);
  });
  const rows = entries.map((e) => e.row);
  const version = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return {
    entries,
    rows,
    version,
    changed: entries.filter((e) => e.row.changed),
    valid: rows.every((r) => !r.issue),
  };
}

function sign(input: BulkInput, actor: string, preview: Omit<BulkCommit["preview"], "proof">) {
  return createHmac("sha256", env.JWT_SECRET)
    .update(
      JSON.stringify([
        "catalog-bulk-v1",
        env.DEPLOYMENT_ID,
        env.DEMO_MODE ? getDemoGeneration() : null,
        actor,
        input,
        preview.id,
        preview.expiresAt,
        preview.version,
      ]),
    )
    .digest("hex");
}

export async function previewBulk(input: BulkInput, actor: string) {
  const result = await prisma.$transaction((tx) => plan(tx, input), {
    isolationLevel: "RepeatableRead",
  });
  const approval = {
    id: randomUUID(),
    expiresAt: Date.now() + 15 * 60 * 1000,
    version: result.version,
  };
  return {
    rows: result.rows,
    changed: result.changed.length,
    preview:
      result.valid && result.changed.length
        ? { ...approval, proof: sign(input, actor, approval) }
        : null,
  };
}

export async function applyBulk({ input, preview }: BulkCommit, actor: string, images: string[]) {
  const { action } = input;
  if (
    !timingSafeEqual(
      Buffer.from(preview.proof, "hex"),
      Buffer.from(sign(input, actor, preview), "hex"),
    )
  )
    throw new ApiError(409, "Preview these changes again.");
  const result = await prisma
    .$transaction(
      async (tx) => {
        await lockShopOrders(tx);
        const previous = await tx.auditEvent.findFirst({
          where: { entityType: "CatalogBulk", entityId: preview.id, actorId: actor },
          select: { details: true },
        });
        if (previous)
          return { duplicate: true, count: (previous.details as { ids: string[] }).ids.length };
        if (preview.expiresAt < Date.now())
          throw new ApiError(409, "Preview expired. Review your changes again.");
        if (action.kind === "category" || action.kind === "restore")
          await tx.$executeRaw`LOCK TABLE "Category" IN SHARE MODE`;
        const result = await plan(tx, input);
        if (!result.valid || !result.changed.length || result.version !== preview.version)
          throw stale();
        const ids: string[] = [];
        for (const [i, { item, patch }] of result.changed.entries()) {
          if (action.kind === "images") patch.imageUrl = images[i]!;
          const updated = await tx.menuItem.updateMany({
            where: { id: item.id, updatedAt: item.updatedAt, isActive: item.isActive },
            data: patch,
          });
          if (updated.count !== 1) throw stale();
          const active = patch.isActive ?? item.isActive;
          if (patch.isActive !== undefined || patch.isAvailable !== undefined)
            await syncDailyMenuAvailability(
              tx,
              item,
              active && (patch.isAvailable ?? item.isAvailable),
            );
          if (patch.stock !== undefined)
            await recordMovement(tx, item, {
              kind: patch.stock === null ? "STOCK_ADJUSTED" : "OPENING",
              before: item.stock,
              after: patch.stock,
              actorId: actor,
              reference: preview.id,
            });
          ids.push(item.id);
        }
        await recordAuditEvent(tx, actor, preview.id, {
          entityType: "CatalogBulk",
          action: actions[action.kind],
          details: { ids },
        });
        return { duplicate: false, count: ids.length };
      },
      { timeout: 20000 },
    )
    .catch(catalogConflict);
  return result;
}

const actions = {
  barcodes: "BARCODES_GENERATED",
  category: "CATEGORY_CHANGED",
  price: "PRICE_CHANGED",
  availability: "AVAILABILITY_CHANGED",
  kitchen: "KITCHEN_ROUTING_CHANGED",
  track: "TRACKING_ENABLED",
  untrack: "TRACKING_DISABLED",
  archive: "ARCHIVED",
  restore: "RESTORED",
  removeImages: "PHOTOS_REMOVED",
  images: "PHOTOS_UPDATED",
} as const;
