import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { getDemoGeneration } from "../demo/generation";
import { ApiError } from "../utils/errors";
import { parseCatalogCsv, type CommitInput, type PreviewInput } from "../validators/catalogCsv";
import { recordAuditEvent } from "./auditLog.service";
import { catalogConflict, productNames } from "./catalog.service";
import { menuCreateData, type NewMenuItem } from "./menu.service";
import { lockShopOrders } from "./orderLock";
import { getOrderingSettings } from "./orderingDefaults.service";
import { notifyStockChange } from "./productStock.service";

type Tx = Prisma.TransactionClient;
const key = (name: string) => name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
type Identity = {
  productCode?: string | null;
  variantSize?: string | null;
  variantColor?: string | null;
};
const variantKey = (row: Identity) =>
  JSON.stringify([
    row.productCode?.toUpperCase(),
    key(row.variantSize ?? ""),
    key(row.variantColor ?? ""),
  ]);
const nameKey = (category: string, name: string) => JSON.stringify([category, key(name)]);
type IssueRow = { line: number; errors: string[] };
function checkDuplicate(seen: Map<string, IssueRow>, value: string, row: IssueRow, field: string) {
  const prior = seen.get(value);
  if (!prior) {
    seen.set(value, row);
    return;
  }
  if (prior === row) return;
  const message = "Duplicate " + field + " on line ";
  if (!prior.errors.some((e) => e.startsWith(message))) prior.errors.push(message + row.line + ".");
  row.errors.push(message + prior.line + ".");
}

async function buildPlan(
  tx: Tx,
  parsed: ReturnType<typeof parseCatalogCsv>,
  createCategories: boolean,
) {
  const categories = await tx.category.findMany({
    select: { id: true, nameEn: true, isActive: true, orderIndex: true },
  });
  const byName = new Map<string, typeof categories>();
  const additions = new Map<string, string>();
  let lastIndex = -1;
  for (const category of categories) {
    const k = key(category.nameEn);
    const matches = byName.get(k) ?? [];
    matches.push(category);
    byName.set(k, matches);
    if (category.isActive) lastIndex = Math.max(lastIndex, category.orderIndex);
  }
  const codes = new Map<string, IssueRow>(),
    variants = new Map<string, IssueRow>(),
    names = new Map<string, IssueRow>();
  const products: { line: number; category: string; item: NewMenuItem; errors: string[] }[] = [];
  const productCodes = new Set<string>(),
    uncodedCategories = new Set<string>();
  for (const record of parsed) {
    const { line, row, errors } = record;
    if (!row) continue;
    const k = key(row.category);
    const matches = byName.get(k) ?? [];
    const active = matches.filter((c) => c.isActive);
    const category = active[0];
    if (active.length > 1)
      errors.push("Multiple active categories match this name. Rename one first.");
    if (!category) {
      if (matches.length) errors.push("This category is inactive. Restore it first.");
      else if (!createCategories)
        errors.push(
          "Category not found. Enable creation of missing categories or change the name.",
        );
      else if (!additions.has(k)) additions.set(k, row.category);
    }
    const item: NewMenuItem = {
      categoryId: category?.id ?? "",
      nameEn: row.nameEn,
      nameMy: row.nameMy ?? row.nameEn,
      nameTh: row.nameTh ?? row.nameEn,
      price: row.price,
      sku: row.sku ?? null,
      barcode: row.barcode ?? null,
      productCode: row.productCode ?? null,
      variantColor: row.variantColor ?? null,
      variantSize: row.variantSize ?? null,
      sendToKitchen: row.sendToKitchen,
      hasStockTracking: row.stock !== undefined,
      ...(row.stock !== undefined
        ? { stock: row.stock, initialStock: row.initialStock ?? row.stock }
        : {}),
      isAvailable: row.stock === 0 ? false : (row.isAvailable ?? true),
      boxFeeEnabled: row.boxFee !== undefined,
      ...(row.boxFee !== undefined ? { boxFee: row.boxFee } : {}),
      ...(row.descriptionEn ? { descriptionEn: row.descriptionEn } : {}),
      ...(row.descriptionMy ? { descriptionMy: row.descriptionMy } : {}),
      ...(row.descriptionTh ? { descriptionTh: row.descriptionTh } : {}),
    };
    try {
      Object.assign(item, productNames(item));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      errors.push(error.message);
    }
    for (const code of new Set([item.sku, item.barcode]))
      if (code) checkDuplicate(codes, code, record, "SKU or barcode");
    if (item.productCode) {
      productCodes.add(item.productCode);
      checkDuplicate(variants, variantKey(item), record, "variant");
    }
    if (!item.sku && !item.barcode) {
      if (category) uncodedCategories.add(category.id);
      checkDuplicate(names, nameKey(k, item.nameEn), record, "uncoded name in this category");
    }
    products.push({
      line,
      category: category?.nameEn ?? additions.get(k) ?? row.category,
      item,
      errors,
    });
  }
  // An uncoded item must also be unambiguous against coded rows in this
  // upload, regardless of which row comes first. Coded siblings may share names.
  for (const product of products) {
    const { item, category } = product;
    if (!item.sku && !item.barcode) continue;
    const name = nameKey(key(category), item.nameEn);
    if (names.has(name)) checkDuplicate(names, name, product, "uncoded name in this category");
  }
  const identifiers = [...codes.keys()];
  const existing = await tx.menuItem.findMany({
    where: {
      OR: [
        { sku: { in: identifiers } },
        { barcode: { in: identifiers } },
        { isActive: true, productCode: { in: [...productCodes] } },
        { isActive: true, categoryId: { in: [...uncodedCategories] } },
      ],
    },
    select: {
      sku: true,
      barcode: true,
      isActive: true,
      nameEn: true,
      categoryId: true,
      productCode: true,
      variantSize: true,
      variantColor: true,
    },
  });
  const usedCodes = new Set<string>(),
    usedVariants = new Set<string>(),
    usedNames = new Set<string>();
  for (const current of existing) {
    if (current.sku) usedCodes.add(current.sku);
    if (current.barcode) usedCodes.add(current.barcode);
    if (current.isActive && current.productCode) usedVariants.add(variantKey(current));
    if (current.isActive) usedNames.add(nameKey(current.categoryId, current.nameEn));
  }
  for (const { item, errors } of products) {
    if (item.sku && usedCodes.has(item.sku)) errors.push("SKU already used as a SKU or barcode.");
    if (item.barcode && usedCodes.has(item.barcode))
      errors.push("Barcode already used as a SKU or barcode.");
    if (item.productCode && usedVariants.has(variantKey(item)))
      errors.push("This product size and color already exist.");
    if (!item.sku && !item.barcode && usedNames.has(nameKey(item.categoryId, item.nameEn)))
      errors.push("An item with this name already exists in this category. Provide a unique SKU.");
  }
  const issues = parsed
    .filter((r) => r.errors.length)
    .map(({ line, errors }) => ({ line, errors }));
  const newCategories = [...additions.values()];
  const version = createHash("sha256")
    .update(JSON.stringify([products, newCategories]))
    .digest("hex");
  return { products, newCategories, issues, version, lastIndex };
}

// The server signs only clean previews and binds the original CSV to this
// administrator, deployment and demo generation. No uploaded file is persisted.
function proof(
  input: PreviewInput,
  actorId: string,
  review: Omit<CommitInput["preview"], "proof">,
) {
  return createHmac("sha256", env.JWT_SECRET)
    .update(
      JSON.stringify([
        "catalog-preview-v1",
        env.DEPLOYMENT_ID,
        env.DEMO_MODE ? getDemoGeneration() : null,
        actorId,
        review.id,
        review.expiresAt,
        review.version,
        input.createCategories,
        input.csv,
      ]),
    )
    .digest("hex");
}

export async function previewCatalog(input: PreviewInput, actorId: string) {
  const parsed = parseCatalogCsv(input.csv);
  const plan = await prisma.$transaction((tx) => buildPlan(tx, parsed, input.createCategories), {
    isolationLevel: "RepeatableRead",
  });
  const review = {
    id: randomUUID(),
    expiresAt: Date.now() + 15 * 60 * 1000,
    version: plan.version,
  };
  return {
    total: parsed.length,
    newCategories: plan.newCategories,
    issues: plan.issues,
    rows: plan.products.map(({ line, category, item }) => ({
      line,
      category,
      name: item.nameEn,
      price: item.price,
      sku: item.sku,
      barcode: item.barcode,
      stock: item.stock ?? null,
      initialStock: item.initialStock ?? null,
      sendToKitchen: item.sendToKitchen,
      isAvailable: item.isAvailable,
      productCode: item.productCode,
      boxFee: item.boxFee ?? null,
    })),
    preview: plan.issues.length ? null : { ...review, proof: proof(input, actorId, review) },
  };
}

export async function importCatalog(input: CommitInput, actorId: string) {
  const review = input.preview;
  if (
    !timingSafeEqual(
      Buffer.from(review.proof, "hex"),
      Buffer.from(proof(input, actorId, review), "hex"),
    )
  )
    throw new ApiError(409, "The file or preview changed. Preview it again.");
  const parsed = parseCatalogCsv(input.csv);
  const result = await prisma
    .$transaction(
      async (tx) => {
        await lockShopOrders(tx);
        const previous = await tx.auditEvent.findFirst({
          where: { entityType: "Catalog", action: "IMPORTED", entityId: review.id, actorId },
          select: { details: true },
        });
        if (previous) return { duplicate: true, summary: previous.details };
        if (review.expiresAt < Date.now())
          throw new ApiError(409, "Preview expired. Preview the file again.");
        // Category edits do not otherwise take the order lock. Keep active name
        // resolution and optional category creation stable until the batch commits.
        await tx.$executeRaw`LOCK TABLE "Category" IN SHARE ROW EXCLUSIVE MODE`;
        const plan = await buildPlan(tx, parsed, input.createCategories);
        if (plan.issues.length || review.version !== plan.version)
          throw new ApiError(409, "The catalog changed. Preview the file again before importing.");
        const categoryIds = new Map<string, string>();
        if (plan.newCategories.length) {
          const categories = plan.newCategories.map((nameEn, i) => {
            const id = randomUUID();
            categoryIds.set(key(nameEn), id);
            return {
              id,
              nameEn,
              nameMy: nameEn,
              nameTh: nameEn,
              orderIndex: plan.lastIndex + i + 1,
            };
          });
          await tx.category.createMany({ data: categories });
        }
        const { defaultBoxFee } = await getOrderingSettings(tx);
        const items = plan.products.map(({ category, item }) => ({
          ...menuCreateData(item, defaultBoxFee),
          id: randomUUID(),
          categoryId: item.categoryId || categoryIds.get(key(category))!,
        }));
        await tx.menuItem.createMany({ data: items });
        const movements = items
          .filter((i) => i.hasStockTracking)
          .map((item) => ({
            menuItemId: item.id,
            itemName: item.nameEn,
            sku: item.sku ?? null,
            kind: "OPENING" as const,
            before: null,
            after: item.stock ?? null,
            actorId,
            reference: review.id,
          }));
        if (movements.length) await tx.productMovement.createMany({ data: movements });
        const summary = {
          items: items.length,
          tracked: movements.length,
          categories: plan.newCategories.length,
        };
        await recordAuditEvent(tx, actorId, review.id, {
          entityType: "Catalog",
          action: "IMPORTED",
          details: summary,
        });
        return { duplicate: false, summary };
      },
      { timeout: 15000 },
    )
    .catch(catalogConflict);
  if (!result.duplicate) await notifyStockChange();
  return result;
}
