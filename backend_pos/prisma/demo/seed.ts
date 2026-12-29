import { recordOpeningStock } from "../../src/services/stockMovement";
import {
  addSampleCatalog,
  isUnconfiguredDemoProfile,
  sampleProfile,
  type SampleCatalog,
} from "./samples";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  lstat,
  writeFile,
} from "node:fs/promises";
import type { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import fixture from "./catalogue.json";
import { DEMO_LOCK, DEMO_OWNER, assertDemoTarget } from "../../src/demo/target";
import { PUBLIC_DEMO_ACCOUNTS } from "../../src/demo/credentials";

// Explicit list: a new application table must be reviewed before it joins demo reset.
const TABLES = [
  "AuditEvent",
  "LoyaltyEntry",
  "LoyaltySale",
  "LoyaltyMember",
  "LoyaltyProgram",
  "CustomerOrder",
  "CustomerProfile",
  "SalesPromotion",
  "SplitRefund",
  "SplitTender",
  "StripeWebhookEvent",
  "StripeRefund",
  "StripePayment",
  "CashMovement",
  "CashShift",
  "KitchenTicketEvent",
  "KitchenTicketItem",
  "KitchenTicket",
  "RetailReturn",
  "ProductReceipt",
  "ProductMovement",
  "PurchaseLine",
  "PurchaseOrder",
  "RetailSaleCost",
  "CostSnapshot",
  "Supplier",
  "OrderItemModifier",
  "OrderItemAddOn",
  "OrderIdempotencyKey",
  "PrintJob",
  "OrderItem",
  "Order",
  "DishAdjustment",
  "DailySpecial",
  "MenuItemModifierGroup",
  "ModifierOption",
  "MenuItemAddOn",
  "recipe_items",
  "MenuItem",
  "Category",
  "AddOn",
  "ModifierGroup",
  "expenses",
  "inventory_batch_usages",
  "inventory_transactions",
  "inventory_batches",
  "ingredients",
  "User",
  "Table",
  "ShopSettings",
  "DemoState",
];
const OWNER_FILE = ".demo-owner.json";
type Config = Parameters<typeof assertDemoTarget>[0];
type Tx = Prisma.TransactionClient;
const cents = (amount: number) => Math.round(amount * 100) / 100;
const day = (offset: number) => new Date(Date.now() - offset * 86400000 - 600000);
const exists = async (name: string) => {
  try {
    return await lstat(name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

async function checkUploadOwnership(
  root: string,
  database: string,
  required: boolean,
  generation?: string,
) {
  const parent = await lstat(path.dirname(root));
  if (parent.isSymbolicLink()) throw new Error("Demo upload parent must not be a symbolic link.");
  const info = await exists(root);
  if (!info) {
    if (required) throw new Error("Demo uploads are missing their ownership marker.");
    return false;
  }
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new Error("Demo uploads must be an owned directory.");
  const files = await readdir(root);
  if (!files.length && !required) return true;
  const markerPath = path.join(root, OWNER_FILE);
  const markerInfo = await exists(markerPath);
  if (!markerInfo?.isFile() || markerInfo.isSymbolicLink())
    throw new Error("Refusing to replace uploads without the demo ownership marker.");
  const marker = JSON.parse(await readFile(markerPath, "utf8"));
  if (marker.owner !== DEMO_OWNER || marker.database !== database)
    throw new Error("Demo upload ownership marker does not match.");
  if (generation && marker.generation !== generation)
    throw new Error(
      "Demo upload generation does not match the database. Review recovery backups before reset.",
    );
  return true;
}

async function assertEmptyDatabase(tx: Tx) {
  for (const name of TABLES.filter((name) => name !== "ShopSettings")) {
    const result = await tx.$queryRawUnsafe<Array<{ count: bigint }>>(
      `SELECT count(*) AS count FROM "${name}"`,
    );
    if (Number(result[0]!.count) !== 0)
      throw new Error("Refusing to seed a nonempty database without the demo ownership marker.");
  }
  const profiles = await tx.shopSettings.findMany();
  if (profiles.some((profile) => !isUnconfiguredDemoProfile(profile)))
    throw new Error("Refusing to replace a configured shop profile.");
}

async function populate(tx: Tx, generation: string, catalog?: SampleCatalog) {
  const users = await Promise.all(
    PUBLIC_DEMO_ACCOUNTS.map(async (account) =>
      tx.user.create({
        data: {
          id: randomUUID(),
          name: account.name,
          email: account.email,
          role: account.role,
          password: await bcrypt.hash(account.password, 10),
        },
      }),
    ),
  );
  if (catalog) {
    await tx.shopSettings.create({ data: { id: "shop", ...sampleProfile(catalog) } });
    if (catalog === "cafe")
      await tx.table.create({ data: { name: "Table 1", availabilityMode: "MANUAL_OPEN" } });
    const { created } = await addSampleCatalog(tx, catalog);
    await tx.demoState.create({ data: { id: "workspace", owner: DEMO_OWNER, generation } });
    return { menus: created, ingredients: 0, orders: 0, users: users.length, images: created };
  }
  await tx.shopSettings.create({
    data: {
      id: "shop",
      name: "Maple Demo Cafe",
      storefrontPreset: "FOOD",
      address: "123 Fictional Lane, Sample Town",
      phone: "0000000000",
      email: "hello@example.test",
      taxId: "DEMO-NOT-A-TAX-ID",
      receiptHeader: "Demonstration only - not a tax invoice",
      receiptFooter: "Thank you for trying POS Platform",
      wifiSsid: "Demo Guest",
      wifiPassword: "fictional-demo-wifi",
      publishGuestWifi: false,
      showPublicPrices: true,
    },
  });
  const tables = [];
  for (const { name, deliveryLink } of [
    ...["Table 1", "Table 2", "Table 3", "Table 4", "Garden"].map((name) => ({
      name,
      deliveryLink: false,
    })),
    { name: "Delivery", deliveryLink: true },
  ])
    tables.push(
      await tx.table.create({
        data: {
          id: randomUUID(),
          name,
          deliveryLink,
          isActive: true,
          availabilityMode: "MANUAL_OPEN",
        },
      }),
    );
  const categories = new Map<string, string>();
  for (const row of fixture.categories) {
    const id = randomUUID();
    categories.set(row.key, id);
    await tx.category.create({
      data: {
        id,
        nameEn: row.nameEn,
        nameMy: row.nameMy,
        nameTh: row.nameTh,
        scheduledOnly: row.scheduledOnly ?? false,
        orderIndex: row.orderIndex,
      },
    });
  }
  const menus = new Map<string, Awaited<ReturnType<typeof tx.menuItem.create>>>();
  for (const row of fixture.menuItems) {
    const { key, categoryKey, image, ...values } = row;
    menus.set(
      key,
      await tx.menuItem.create({
        data: {
          ...values,
          id: randomUUID(),
          categoryId: categories.get(categoryKey)!,
          imageUrl: image ? `/uploads/menu/demo/${path.basename(image)}` : null,
        },
      }),
    );
  }
  const addons = new Map<string, string>();
  for (const { key, ...values } of fixture.addOns) {
    const id = randomUUID();
    addons.set(key, id);
    await tx.addOn.create({ data: { id, ...values } });
  }
  for (const row of fixture.menuAddOns)
    await tx.menuItemAddOn.create({
      data: { menuItemId: menus.get(row.menuKey)!.id, addOnId: addons.get(row.addOnKey)! },
    });
  const groups = new Map<string, string>(),
    options = new Map<string, string>();
  for (const { key, ...values } of fixture.modifierGroups) {
    const id = randomUUID();
    groups.set(key, id);
    await tx.modifierGroup.create({ data: { id, ...values } });
  }
  for (const { key, groupKey, linkedMenuKey, ...values } of fixture.modifierOptions) {
    const id = randomUUID();
    options.set(key, id);
    await tx.modifierOption.create({
      data: {
        id,
        ...values,
        modifierGroupId: groups.get(groupKey)!,
        linkedMenuItemId: linkedMenuKey ? menus.get(linkedMenuKey)!.id : null,
      },
    });
  }
  for (const row of fixture.menuModifierGroups)
    await tx.menuItemModifierGroup.create({
      data: {
        menuItemId: menus.get(row.menuKey)!.id,
        modifierGroupId: groups.get(row.groupKey)!,
        minSelection: row.minSelection,
        maxSelection: row.maxSelection,
        defaultModifierOptionId: row.defaultOptionKey ? options.get(row.defaultOptionKey)! : null,
      },
    });
  const ingredients = new Map<string, number>();
  for (const row of fixture.ingredients) {
    const ingredient = await tx.ingredient.create({
      data: {
        name: row.name,
        name_mm: row.nameMy,
        unit: row.unit,
        minimum_stock: row.minimumStock,
      },
    });
    ingredients.set(row.key, ingredient.id);
    let stock = 0;
    const batches = [];
    for (let index = 0; index < 2; index++) {
      const quantity = row.initialStock / 2,
        cost = row.unitCost * (index ? 1.1 : 1);
      const purchasedAt = day(index ? 4 : 14);
      const batch = await tx.inventoryBatch.create({
        data: {
          ingredient_id: ingredient.id,
          original_quantity: quantity,
          remaining_quantity: quantity,
          unit_cost: cost,
          total_cost: cents(quantity * cost),
          purchased_at: purchasedAt,
        },
      });
      const transaction = await tx.inventoryTransaction.create({
        data: {
          ingredient_id: ingredient.id,
          type: "RESTOCK",
          quantity,
          previous_stock: stock,
          new_stock: stock + quantity,
          notes: "DEMO: fictional opening stock",
          created_at: purchasedAt,
        },
      });
      await tx.expense.create({
        data: {
          title: `Demo ${row.name} restock`,
          amount: cents(quantity * cost),
          type: "INVENTORY",
          ingredient_id: ingredient.id,
          inventory_transaction_id: transaction.id,
          inventory_batch_id: batch.id,
          notes: "DEMO: fictional supplier and cost",
          expense_date: purchasedAt,
        },
      });
      batches.push({ ...batch, remaining_quantity: quantity });
      stock += quantity;
    }
    for (const [type, quantity] of [
      ["USED", row.key === "chili" ? stock - 1 : row.initialStock / 10],
      ...(row.key === "eggs" ? [["WASTE", 3]] : []),
    ] as Array<["USED" | "WASTE", number]>) {
      const usedAt = day(type === "USED" ? 1 : 0);
      const movement = await tx.inventoryTransaction.create({
        data: {
          ingredient_id: ingredient.id,
          type,
          quantity,
          previous_stock: stock,
          new_stock: stock - quantity,
          notes: "DEMO: illustrative kitchen inventory movement",
          created_at: usedAt,
        },
      });
      let needed = quantity;
      for (const batch of batches) {
        const amount = Math.min(needed, batch.remaining_quantity);
        if (amount <= 0) continue;
        batch.remaining_quantity -= amount;
        needed -= amount;
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: { remaining_quantity: batch.remaining_quantity },
        });
        await tx.inventoryBatchUsage.create({
          data: {
            inventory_batch_id: batch.id,
            inventory_transaction_id: movement.id,
            quantity: amount,
            unit_cost: batch.unit_cost,
            total_cost: cents(amount * batch.unit_cost),
            created_at: usedAt,
          },
        });
      }
      stock -= quantity;
    }
    await tx.ingredient.update({ where: { id: ingredient.id }, data: { current_stock: stock } });
  }
  for (const row of fixture.recipes)
    await tx.recipeItem.create({
      data: {
        menu_id: menus.get(row.menuKey)!.id,
        ingredient_id: ingredients.get(row.ingredientKey)!,
        quantity: row.quantity,
      },
    });
  for (const [index, title] of [
    "Demo rent",
    "Demo electricity",
    "Demo packaging",
    "Demo cleaning",
  ].entries())
    await tx.expense.create({
      data: {
        title,
        amount: [1800, 650, 300, 200][index]!,
        type: "OTHER",
        notes: "DEMO: fictional operating expense",
        expense_date: day(index + 1),
      },
    });
  const menuRows = [...menus.values()];
  const sold = new Map<string, number>();
  for (let index = 0; index < 31; index++) {
    const active = index >= 28,
      cancelled = index === 27;
    const orderType = (["DINE_IN", "TAKEAWAY", "DELIVERY"] as const)[index % 3]!;
    const createdAt = active ? day(0) : day(Math.floor(index / 2));
    const item = menuRows[index % menuRows.length]!;
    const itemKey = fixture.menuItems[index % menuRows.length]!.key;
    const selectedOptions = fixture.menuModifierGroups
      .filter((group) => group.menuKey === itemKey)
      .flatMap((group) => {
        const choice = group.defaultOptionKey
          ? fixture.modifierOptions.find((option) => option.key === group.defaultOptionKey)
          : index % 4 === 0
            ? fixture.modifierOptions.find(
                (option) => option.groupKey === group.groupKey && option.isActive,
              )
            : undefined;
        return choice ? [choice] : [];
      });
    const addOnLink =
      index % 5 === 0
        ? fixture.menuAddOns.find(
            (link) =>
              link.menuKey === itemKey &&
              fixture.addOns.some((addon) => addon.key === link.addOnKey && addon.isActive),
          )
        : undefined;
    const selectedAddOn = addOnLink
      ? fixture.addOns.find((addon) => addon.key === addOnLink.addOnKey)
      : undefined;
    const quantity = (index % 2) + 1,
      price = Number(item.price);
    const boxFee =
      orderType !== "DINE_IN" && item.boxFeeEnabled ? Number(item.boxFee) * quantity : 0;
    const modifierTotal =
      selectedOptions.reduce((sum, option) => sum + option.extraPrice, 0) * quantity;
    const addOnTotal = (selectedAddOn?.price || 0) * quantity;
    const subtotal = price * quantity + boxFee + modifierTotal + addOnTotal,
      deliveryFee = orderType === "DELIVERY" ? 20 : 0;
    const grandTotal = subtotal + deliveryFee;
    const table = orderType === "DINE_IN" ? tables[active ? 0 : index % 5]! : null;
    await tx.order.create({
      data: {
        id: randomUUID(),
        orderNumber: `DEMO-${String(index + 1).padStart(4, "0")}`,
        orderType,
        status: cancelled ? "CANCELLED" : active ? "OPEN" : "COMPLETED",
        paymentStatus: active || cancelled ? "UNPAID" : "PAID",
        paymentMethod: active || cancelled ? null : index % 2 ? "PROMPTPAY" : "CASH",
        paidAt: active || cancelled ? null : new Date(createdAt.getTime() + 300000),
        receivedAmount: active || cancelled ? null : grandTotal,
        changeAmount: active || cancelled ? null : 0,
        paymentNote: active || cancelled ? null : "SIMULATED PAYMENT - NO MONEY MOVED",
        orderNote: "DEMO: fictional order",
        customerName: orderType === "DINE_IN" ? null : "Demo Guest",
        tableId: table?.id || null,
        tableNumber: table?.name || null,
        deliverySessionId: orderType === "DELIVERY" ? randomUUID() : null,
        deliverySessionCode: orderType === "DELIVERY" ? `DEMO-D${index}` : null,
        deliveryAddress:
          orderType === "DELIVERY"
            ? "Demo destination - 20 Fictional Road (not a real delivery)"
            : null,
        subtotal,
        deliveryFee,
        grandTotal,
        createdAt,
        items: {
          create: {
            menuItemId: item.id,
            soldSku: item.sku,
            soldNameEn: item.nameEn,
            soldNameMy: item.nameMy,
            soldNameTh: item.nameTh,
            trackedAtSale: item.hasStockTracking,
            sendToKitchen: item.sendToKitchen,
            quantity,
            unitPrice: price,
            boxFeeTotal: boxFee,
            modifierTotal,
            addOnTotal,
            lineTotal: subtotal,
            status: cancelled ? "CANCELLED" : "ACTIVE",
            customerNote: "DEMO: sample item note",
            modifiers: {
              create: selectedOptions.map((option) => ({
                modifierOptionId: options.get(option.key)!,
                extraPrice: option.extraPrice,
              })),
            },
            addOns: {
              create: selectedAddOn
                ? [{ addOnId: addons.get(selectedAddOn.key)!, price: selectedAddOn.price }]
                : [],
            },
          },
        },
      },
    });
    if (!cancelled) sold.set(item.id, (sold.get(item.id) || 0) + quantity);
  }
  // Menu stock tracking and ingredient FIFO are separate existing application features.
  for (const item of menuRows.filter((menu) => menu.hasStockTracking))
    await tx.menuItem.update({
      where: { id: item.id },
      data: { stock: Math.max(0, 30 - (sold.get(item.id) || 0)) },
    });
  const staffMenu = menus.get("menu-009")!;
  await tx.dishAdjustment.create({
    data: {
      menuItemId: staffMenu.id,
      quantity: 1,
      reason: "STAFF_CONSUMPTION",
      trackedAtUse: staffMenu.hasStockTracking,
    },
  });
  await tx.menuItem.update({
    where: { id: staffMenu.id },
    data: { stock: Math.max(0, 29 - (sold.get(staffMenu.id) || 0)) },
  });
  // The demo starts after the fictional historical sales and staff use.
  const openingItems = await tx.menuItem.findMany({
    where: { hasStockTracking: true, id: { in: menuRows.map((item) => item.id) } },
  });
  for (const item of openingItems) await recordOpeningStock(tx, item);
  const days = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ] as const;
  for (const dayOfWeek of days)
    for (const key of ["menu-009", "menu-013", "menu-014", "menu-015"])
      await tx.dailySpecial.create({ data: { dayOfWeek, menuItemId: menus.get(key)!.id } });
  await tx.demoState.create({ data: { id: "workspace", owner: DEMO_OWNER, generation } });
  return {
    menus: menus.size,
    ingredients: ingredients.size,
    orders: 31,
    users: users.length,
    images: fixture.menuItems.filter((menu) => menu.image).length,
  };
}

export async function seedDemo(
  prisma: PrismaClient,
  configuration: Config,
  reset = false,
  confirmation?: string,
  catalog?: SampleCatalog,
) {
  const { database } = assertDemoTarget(configuration);
  if (reset && confirmation !== database)
    throw new Error(
      "Reset requires the exact demo database confirmation. Stop the demo API first.",
    );
  const root = path.resolve(configuration.UPLOAD_DIR!);
  await mkdir(path.dirname(root), { recursive: true });
  let stage: string | null = null,
    backup: string | null = null,
    replaced = false,
    committed = false;
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const lock = await tx.$queryRaw<
          Array<{ locked: boolean }>
        >`SELECT pg_try_advisory_xact_lock(${DEMO_LOCK}::bigint) AS locked`;
        if (!lock[0]?.locked)
          throw new Error(
            "Stop the demo API before seed/reset; an active demo runtime holds the database lock.",
          );
        const state = await tx.demoState.findUnique({ where: { id: "workspace" } });
        if (state && state.owner !== DEMO_OWNER)
          throw new Error("Demo ownership marker does not match.");
        if (state && !reset) {
          await checkUploadOwnership(root, database, true, state.generation);
          return { alreadySeeded: true, generation: state.generation };
        }
        if (reset && !state)
          throw new Error(
            "Reset requires an existing demo ownership marker. Use demo:seed for first setup.",
          );
        if (!state) await assertEmptyDatabase(tx);
        const hadRoot = await checkUploadOwnership(root, database, Boolean(state));
        const generation = randomUUID();
        stage = await mkdtemp(path.join(path.dirname(root), ".demo-seed-stage-"));
        await writeFile(
          path.join(stage, OWNER_FILE),
          JSON.stringify({ owner: DEMO_OWNER, database, generation }),
          { mode: 0o600 },
        );
        await mkdir(path.join(stage, "menu/demo"), { recursive: true });
        if (!catalog)
          for (const menu of fixture.menuItems)
            if (menu.image)
              await copyFile(
                path.join(__dirname, "assets", path.basename(menu.image)),
                path.join(stage, "menu/demo", path.basename(menu.image)),
              );
        if (hadRoot) {
          backup = `${root}.backup-${randomUUID()}`;
          await rename(root, backup);
        }
        await rename(stage, root);
        stage = null;
        replaced = true;
        await tx.$executeRawUnsafe(
          `TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(", ")}${configuration.DEMO_HOSTED ? "" : " RESTART IDENTITY"}`,
        );
        return { alreadySeeded: false, generation, ...(await populate(tx, generation, catalog)) };
      },
      { timeout: 60000, maxWait: 5000 },
    );
    committed = true;
    if (backup) {
      await rm(backup, { recursive: true });
      backup = null;
    }
    return result;
  } catch (error) {
    if (!committed) {
      if (replaced) await rm(root, { recursive: true, force: true });
      if (backup) await rename(backup, root);
    }
    throw error;
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true });
  }
}
