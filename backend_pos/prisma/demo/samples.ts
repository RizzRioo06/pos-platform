import { recordOpeningStock } from "../../src/services/stockMovement";
import type { Prisma, ShopSettings } from "@prisma/client";
import {
  DEFAULT_SHOP_PROFILE,
  DEFAULT_WORKFLOW_PREFERENCES,
  ORDERING_PRESETS,
} from "../../src/config/shopDefaults";
import { z } from "zod";
import packs from "./catalogPacks.json";
import { prepareProduct } from "../../src/services/catalog.service";
import { lockShopOrders } from "../../src/services/orderLock";

export const sampleCatalog = z.enum(["cafe", "shop", "retail"]);
export type SampleCatalog = z.infer<typeof sampleCatalog>;
export const sampleChoices = Object.entries(packs).map(([key, pack]) => ({
  key,
  name: pack.name,
  count: pack.items.length,
  preset: pack.preset,
}));
export const sampleImages = new Set(
  Object.values(packs).flatMap((pack) => pack.items.map((item) => item.image)),
);

// Run only inside a verified demo transaction. Never upsert an operator's item or replenish inventory.
export async function addSampleCatalog(
  tx: Prisma.TransactionClient,
  key: SampleCatalog,
  actorId?: string,
) {
  await lockShopOrders(tx);
  const pack = packs[key];
  let created = 0;
  for (const row of pack.items) {
    if (
      await tx.menuItem.findFirst({
        where: {
          OR: [
            { sku: row.sku },
            { barcode: row.barcode },
            { sku: row.barcode },
            { barcode: row.sku },
          ],
        },
        select: { id: true },
      })
    )
      continue;
    const { category, name, image, ...fields } = row;
    const group =
      (await tx.category.findFirst({ where: { nameEn: category, isActive: true } })) ??
      (await tx.category.create({
        data: { nameEn: category, nameMy: category, nameTh: category },
      }));
    const item = {
      ...fields,
      categoryId: group.id,
      nameEn: name,
      nameMy: name,
      nameTh: name,
      hasStockTracking: true,
      isAvailable: row.stock > 0,
      boxFee: 0,
      sendToKitchen: key === "cafe",
      imageUrl: "/uploads/menu/samples/" + image,
    };
    const createdItem = await tx.menuItem.create({
      data: { ...item, ...(await prepareProduct(tx, item)) },
    });
    await recordOpeningStock(tx, createdItem, actorId);
    created++;
  }
  return { created, skipped: pack.items.length - created };
}

// Only the untouched migration row may be replaced on first demo setup.
// Account for every persisted field so a new preference requires explicit review.
const initialProfile = {
  ...DEFAULT_SHOP_PROFILE,
  ...DEFAULT_WORKFLOW_PREFERENCES,
  kitchenMode: "PRINT",
  kitchenModeVersion: 0,
  orderingVersion: 0,
  previousOrdering: null,
  defaultOrderType: null,
  defaultBoxFee: null,
  defaultDeliveryFee: null,
  opensAt: null,
  closesAt: null,
} satisfies Omit<ShopSettings, "createdAt" | "updatedAt">;

export function isUnconfiguredDemoProfile(profile: ShopSettings) {
  return (Object.keys(initialProfile) as Array<keyof typeof initialProfile>).every(
    (field) => profile[field] === initialProfile[field],
  );
}

export function sampleProfile(key: SampleCatalog) {
  const pack = packs[key];
  return {
    name: pack.name,
    storefrontPreset: pack.preset,
    ...(key === "cafe" ? ORDERING_PRESETS.tableService : ORDERING_PRESETS.counterService),
  };
}
