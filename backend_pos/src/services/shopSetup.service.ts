import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { DEFAULT_SHOP_PROFILE, WORKFLOW_SUGGESTIONS } from "../config/shopDefaults";
import { shopWeekday } from "../utils/shopCalendar";
import { isTableOpen } from "../utils/tableAvailability";
import { orderingSchema } from "../validators/settings.validator";
import { visibleCatalogItems, visibleModifierOptions } from "./catalogAvailability";
import { getOrderingSettings } from "./orderingDefaults.service";
import {
  kitchenMode,
  outstandingKitchenPrints,
  outstandingKitchenTickets,
} from "./kitchen.service";

type Db = Prisma.TransactionClient;
type Ordering = Awaited<ReturnType<typeof getOrderingSettings>>;

// Only surface work that no longer has a daily shortcut. Count orders across
// shop days using the same scope as the register's open table orders view.
async function inspectHandoff(db: Db, settings: Ordering) {
  return {
    unpaidDineIn: settings.tableOrdering
      ? 0
      : await db.order.count({
          where: { orderType: "DINE_IN", status: "OPEN", paymentStatus: "UNPAID" },
        }),
    kitchenTickets: settings.automaticKitchen
      ? 0
      : await db.kitchenTicket.count({ where: outstandingKitchenTickets }),
    kitchenPrints: settings.automaticKitchen
      ? 0
      : await db.printJob.count({ where: outstandingKitchenPrints }),
  };
}

// Match only the fields a suggestion owns. A brand or a saved preset name
// cannot tell us which features the operator has actually turned on.
function matchingWorkflow(settings: Ordering) {
  for (const [name, fields] of Object.entries(WORKFLOW_SUGGESTIONS)) {
    if (Object.entries(fields).every(([key, value]) => settings[key as keyof Ordering] === value))
      return name;
  }
  return null;
}

async function inspectTables(db: Db, settings: Ordering, now: Date) {
  if (!settings.tableOrdering) return null;
  const tables = await db.table.groupBy({
    by: ["availabilityMode"],
    where: { deliveryLink: false },
    _count: true,
  });
  const result = { total: 0, manualClosed: 0, openNow: 0 };
  for (const group of tables) {
    result.total += group._count;
    if (group.availabilityMode === "MANUAL_CLOSED") result.manualClosed += group._count;
    if (isTableOpen(group, settings, now)) result.openNow += group._count;
  }
  return result;
}

async function inspectCatalog(db: Db, now: Date) {
  const day = shopWeekday(now);
  const categories = await db.category.count({ where: { isActive: true } });
  const active = await db.menuItem.count({
    where: { isActive: true, category: { isActive: true } },
  });
  const hidden = await db.menuItem.count({
    where: { isActive: true, category: { isActive: false } },
  });
  // One row per visible product and filtered counts for required choices.
  // No per-product queries or product lists in the setup response.
  const products = await db.menuItem.findMany({
    where: visibleCatalogItems(day),
    select: {
      nameEn: true,
      isAvailable: true,
      hasStockTracking: true,
      stock: true,
      sku: true,
      sendToKitchen: true,
      allowModifiers: true,
      price: true,
      modifierGroups: {
        where: { minSelection: { gt: 0 }, modifierGroup: { isActive: true } },
        select: {
          minSelection: true,
          maxSelection: true,
          modifierGroup: {
            select: {
              _count: {
                select: {
                  options: { where: visibleModifierOptions(day) },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { id: "asc" },
  });
  const counts = {
    categories,
    active,
    hidden,
    offSchedule: active - products.length,
    available: 0,
    prepared: 0,
    soldOut: 0,
    paused: 0,
    missingPrice: 0,
    blockedChoices: 0,
    choiceExamples: [] as string[],
    limitedReturns: 0,
  };
  for (const item of products) {
    if (item.hasStockTracking && (item.stock ?? 0) <= 0) counts.soldOut++;
    else if (!item.isAvailable) counts.paused++;
    else if (item.price.lte(0)) counts.missingPrice++;
    else if (
      item.modifierGroups.some(
        ({ minSelection, maxSelection, modifierGroup }) =>
          !item.allowModifiers ||
          minSelection > maxSelection ||
          minSelection > modifierGroup._count.options,
      )
    ) {
      counts.blockedChoices++;
      if (counts.choiceExamples.length < 3) counts.choiceExamples.push(item.nameEn);
    } else {
      counts.available++;
      if (item.sendToKitchen) counts.prepared++;
      else if (!item.hasStockTracking || !item.sku?.trim()) counts.limitedReturns++;
    }
  }
  return counts;
}

// A setup check has no writes, no provider or device calls and no persisted
// "complete" flag. All results describe the same revision and shop-local day.
export async function readShopSetup(db: Db, now: Date) {
  const profile = await db.shopSettings.findUnique({
    where: { id: DEFAULT_SHOP_PROFILE.id },
    select: { name: true },
  });
  const name = profile?.name.trim() || DEFAULT_SHOP_PROFILE.name;
  const ordering = await getOrderingSettings(db);
  return {
    checkedAt: now.toISOString(),
    timeZone: env.SHOP_TIME_ZONE,
    name,
    usesDefaultName: name.toLowerCase() === DEFAULT_SHOP_PROFILE.name.toLowerCase(),
    workflow: matchingWorkflow(ordering),
    ordering,
    validOrdering:
      orderingSchema.safeParse(ordering).success &&
      (ordering.defaultOrderType !== "DINE_IN" || ordering.tableOrdering),
    tables: await inspectTables(db, ordering, now),
    kitchen: ordering.automaticKitchen ? await kitchenMode(db) : null,
    handoff: await inspectHandoff(db, ordering),
    catalog: await inspectCatalog(db, now),
  };
}

export function getShopSetup() {
  return prisma.$transaction((tx) => readShopSetup(tx, new Date()), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}
