// Characterize the existing shared POS contract before changing shop workflows.
// Only the isolated test shop is used. No provider or physical printer is contacted.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import test, { after, before } from "node:test";
import { WORKFLOW_SUGGESTIONS } from "../../src/config/shopDefaults";
import { prisma } from "../../src/config/prisma";
import { getCustomerMenu } from "../../src/services/customerMenu.service";
import {
  addItemToDay,
  removeItemFromDay,
  getTodaySpecials,
} from "../../src/services/dailySpecial.service";
import { shopWeekday } from "../../src/utils/shopCalendar";
import {
  getAdminOrderingSettings,
  getOrderingSettings,
  saveOrderingSettings,
} from "../../src/services/orderingDefaults.service";
import { collectShare } from "../../src/services/splitPayment.service";
import { createTable, deleteTable, updateTable } from "../../src/services/table.service";
import { addOrderItem, createOrder, updateOrderStatus } from "../../src/services/order.service";
import {
  confirmOrderGroupPayment,
  getOrderGroupPaymentReview,
} from "../../src/services/payment.service";
import { recordRetailReturn } from "../../src/services/retailReturn.service";
import { enqueueReceipt, receiptHistory } from "../../src/services/receipt.service";
import { paymentView } from "../../src/services/stripeCheckout.service";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { getShopSetup } from "../../src/services/shopSetup.service";

let original: Awaited<ReturnType<typeof readShop>> | undefined;
const readShop = () => prisma.shopSettings.findUnique({ where: { id: "shop" } });
const actorId = randomUUID();
const categoryId = randomUUID();
const tableId = randomUUID();
const prepared = randomUUID();
const merchandise = randomUUID();

before(async () => {
  assertSafeTestDatabase();
  assert.equal(
    await prisma.cashShift.count({ where: { activeSlot: { not: null } } }),
    0,
    "Run with an idle test drawer so the fictional sale cannot enter another test's shift",
  );
  original = await readShop();
  await prisma.shopSettings.deleteMany({ where: { id: "shop" } });
  await prisma.category.create({
    data: { id: categoryId, nameEn: categoryId, nameMy: "Test", nameTh: "Test" },
  });
  await prisma.table.create({
    data: { id: tableId, name: tableId, availabilityMode: "MANUAL_OPEN" },
  });
  // Identical stock and price. Only the preparation flag differs.
  await prisma.menuItem.createMany({
    data: [prepared, merchandise].map((id) => ({
      id,
      categoryId,
      sku: id,
      nameEn: id,
      nameMy: "Test",
      nameTh: "Test",
      price: 50,
      hasStockTracking: true,
      stock: 10,
      sendToKitchen: id === prepared,
    })),
  });
});

after(async () => {
  assertSafeTestDatabase();
  if (original !== undefined) {
    await prisma.shopSettings.deleteMany({ where: { id: "shop" } });
    if (original)
      await prisma.shopSettings.create({
        data: { ...original, previousOrdering: original.previousOrdering ?? Prisma.DbNull },
      });
  }
  await prisma.auditEvent.deleteMany({ where: { actorId } });
  await prisma.retailReturn.deleteMany({ where: { actorId } });
  await prisma.order.deleteMany({ where: { items: { some: { menuItem: { categoryId } } } } });
  await prisma.menuItem.deleteMany({ where: { categoryId } });
  await prisma.table.deleteMany({ where: { id: tableId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await prisma.$disconnect();
});

async function sale(ids: string[], dineIn = false): Promise<string> {
  const { order } = await createOrder(
    {
      ...(dineIn ? { orderType: "DINE_IN", tableId } : { orderType: "TAKEAWAY" }),
      items: ids.map((menuItemId) => ({ menuItemId, quantity: 1 })),
    },
    { actorId },
  );
  return order.id;
}

test("counter sales have independent bills and receipt history without table, ticket or print job", async () => {
  const id = await sale([merchandise]);
  const other = await sale([merchandise]);
  const review = await getOrderGroupPaymentReview(id);
  assert.deepEqual(
    review.orders.map((o) => o.id),
    [id],
  );
  assert.equal(review.orders[0]?.tableId, null);
  await confirmOrderGroupPayment(
    {
      orderIds: [id],
      paymentMethod: "CASH",
      receivedAmount: 50,
      expectedTotal: 50,
    },
    actorId,
  );
  const history = await receiptHistory(id, true);
  assert.deepEqual(
    history.documents.map((d) => [d.kind, d.amount, d.history.length]),
    [["payment", 5000, 0]],
  );
  assert.equal(await prisma.printJob.count({ where: { orderId: id } }), 0);
  assert.equal(await prisma.kitchenTicket.count({ where: { orderId: id } }), 0);
  assert.equal((await getOrderGroupPaymentReview(other)).totalAmount, 50);
});

test("mixed sales route only prepared lines but keep the full table bill and retail checkout guard", async () => {
  const single = await sale([prepared], true);
  const mixed = await sale([prepared, merchandise], true);
  const review = await getOrderGroupPaymentReview(mixed);
  assert.deepEqual(review.orders.map((o) => o.id).sort(), [single, mixed].sort());
  assert.equal(review.totalAmount, 150);
  const lines = await prisma.orderItem.findMany({
    where: { orderId: mixed },
    include: { costSnapshot: true, retailCost: true },
  });
  const dish = lines.find((l) => l.menuItemId === prepared);
  const goods = lines.find((l) => l.menuItemId === merchandise);
  assert.ok(dish && goods);
  assert.equal(dish.costSnapshot?.basis, "RECIPE");
  assert.equal(dish.retailCost, null);
  assert.ok(goods.retailCost);
  assert.equal(goods.costSnapshot, null);
  const jobs = await prisma.printJob.findMany({ where: { orderId: mixed, printType: "KITCHEN" } });
  const tickets = await prisma.kitchenTicket.findMany({
    where: { orderId: mixed },
    include: { items: true },
  });
  assert.equal(jobs.length + tickets.length, 1);
  const routed = jobs[0]
    ? (jobs[0].payload as { items: { id: string }[] }).items.map((i) => i.id)
    : tickets[0]!.items.map((i) => i.orderItemId);
  assert.deepEqual(routed, [dish.id]);
  // Read the local eligibility calculation only. No Checkout session is created.
  assert.equal((await paymentView(single)).eligible, true);
  assert.equal((await paymentView(mixed)).eligible, false);
});

test("retail visibility is independent of translated category names", async () => {
  const visible = async () =>
    (await getCustomerMenu()).items.some((item) => item.id === merchandise);
  const rename = (nameEn: string) =>
    prisma.category.update({ where: { id: categoryId }, data: { nameEn } });
  try {
    await rename("Specials");
    assert.equal(await visible(), true);
    await rename("Watch specials");
    assert.equal(await visible(), true);
  } finally {
    await rename(categoryId);
  }
});

test("completion cannot hide an unpaid balance, legacy unpaid orders can reopen", async () => {
  const id = await sale([merchandise]);
  await assert.rejects(updateOrderStatus(id, "COMPLETED", actorId), /outstanding balance/);
  assert.equal((await getOrderGroupPaymentReview(id)).totalAmount, 50);
  await prisma.order.update({ where: { id }, data: { status: "COMPLETED" } });
  await updateOrderStatus(id, "OPEN", actorId);
  assert.equal((await getOrderGroupPaymentReview(id)).totalAmount, 50);
  await confirmOrderGroupPayment({ orderIds: [id], paymentMethod: "PROMPTPAY" }, actorId);
  assert.equal((await updateOrderStatus(id, "COMPLETED", actorId)).paymentStatus, "PAID");
});

test("a scheduled category follows shop weekdays and rejects stale carts outside the schedule", async () => {
  assert.equal(shopWeekday(new Date("2026-12-28T16:59:59Z")), "MONDAY");
  assert.equal(shopWeekday(new Date("2026-12-28T17:00:00Z")), "TUESDAY");
  const visible = async () => (await getCustomerMenu()).items.some((i) => i.id === prepared);
  try {
    await prisma.category.update({ where: { id: categoryId }, data: { scheduledOnly: true } });
    assert.equal(await visible(), false);
    await assert.rejects(sale([prepared]), /Catalog changed/);
    await addItemToDay(shopWeekday(), prepared);
    assert.equal(await visible(), true);
    await sale([prepared]);
    await removeItemFromDay(shopWeekday(), prepared);
    assert.equal(await visible(), false);
    await addItemToDay(shopWeekday(), prepared);
    await prisma.category.update({ where: { id: categoryId }, data: { scheduledOnly: false } });
    assert.equal(await visible(), true);
    assert.equal((await getCustomerMenu()).dailySpecialIds.includes(prepared), false);
    assert.equal(
      (await getTodaySpecials()).some((row) => row.menuItemId === prepared),
      false,
    );
  } finally {
    await prisma.dailySpecial.deleteMany({ where: { menuItemId: prepared } });
    await prisma.category.update({ where: { id: categoryId }, data: { scheduledOnly: false } });
  }
});

test("delivery QR purpose is independent of display names", async () => {
  const link = await createTable({ name: randomUUID(), deliveryLink: true });
  try {
    assert.equal((await updateTable(link.id, { name: randomUUID() })).deliveryLink, true);
    await assert.rejects(
      createOrder(
        { orderType: "DINE_IN", tableId: link.id, items: [{ menuItemId: prepared, quantity: 1 }] },
        { actorId },
      ),
      /closed/,
    );
    await prisma.table.update({ where: { id: tableId }, data: { name: "Delivery" } });
    assert.equal(
      (await prisma.table.findUniqueOrThrow({ where: { id: tableId } })).deliveryLink,
      false,
    );
    await sale([prepared], true);
  } finally {
    await prisma.table.delete({ where: { id: link.id } });
  }
});

test("counter preferences suppress tickets independently of stock, cost, provider and receipt history", async () => {
  const defaults = await getOrderingSettings();
  await assert.rejects(
    saveOrderingSettings({ ...defaults, tableOrdering: false }, actorId),
    /default/,
  );
  await assert.rejects(
    saveOrderingSettings({ ...defaults, acceptCash: false, acceptPromptPay: false }, actorId),
    /payment method/,
  );
  const old = await sale([prepared]);
  const next = await saveOrderingSettings(
    {
      ...defaults,
      defaultOrderType: "TAKEAWAY",
      tableOrdering: false,
      automaticKitchen: false,
      acceptCash: false,
      printReceiptByDefault: false,
    },
    actorId,
  );
  await assert.rejects(sale([prepared], true), /Table ordering/);
  await assert.rejects(
    createOrder(
      { orderType: "TAKEAWAY", tableId, items: [{ menuItemId: prepared, quantity: 1 }] },
      { publicOrder: true },
    ),
    /Table ordering/,
  );
  const id = await sale([prepared]);
  const retail = await sale([merchandise]);
  assert.equal((await paymentView(id)).eligible, true);
  assert.equal((await paymentView(retail)).eligible, false);
  assert.equal(await prisma.costSnapshot.count({ where: { orderItem: { orderId: id } } }), 1);
  assert.equal(await prisma.retailSaleCost.count({ where: { orderItem: { orderId: retail } } }), 1);
  const review = await getOrderGroupPaymentReview(id);
  assert.deepEqual(review.checkoutRules, {
    acceptCash: false,
    acceptPromptPay: true,
    printReceiptByDefault: false,
  });
  await assert.rejects(
    confirmOrderGroupPayment(
      { orderIds: [id], paymentMethod: "CASH", receivedAmount: 50 },
      actorId,
    ),
    /no longer available/,
  );
  await assert.rejects(
    collectShare(
      id,
      {
        requestId: randomUUID(),
        previousId: null,
        version: review.discountVersion!,
        amount: 20,
        share: { mode: "CUSTOM" },
        tender: { method: "CASH", received: 20 },
      },
      actorId,
    ),
    /no longer available/,
  );
  const line = await prisma.orderItem.findFirstOrThrow({ where: { orderId: retail } });
  const balance = async () =>
    (await prisma.menuItem.findUniqueOrThrow({ where: { id: merchandise } })).stock!;
  const soldBalance = await balance();
  await confirmOrderGroupPayment({ orderIds: [retail], paymentMethod: "PROMPTPAY" }, actorId);
  const request = {
    documentId: "payment",
    previousJobId: null,
    confirmed: true,
    paperSize: "58mm",
    receiptLanguage: "EN",
  } as const;
  const receipt = await enqueueReceipt(retail, actorId, request);
  assert.equal(receipt.printType, "RECEIPT");
  assert.equal((await enqueueReceipt(retail, actorId, request)).id, receipt.id);
  assert.equal(await prisma.printJob.count({ where: { orderId: retail } }), 1);
  const refund = {
    itemId: line.id,
    quantity: 1,
    expectedReturned: 0,
    restock: true,
    replacementSku: null,
  };
  assert.equal((await recordRetailReturn(retail, refund, actorId)).refund.toNumber(), 50);
  await assert.rejects(recordRetailReturn(retail, refund, actorId), /quantity changed/);
  assert.equal(await balance(), soldBalance + 1);
  const legacy = await saveOrderingSettings(
    {
      version: next.version,
      defaultOrderType: "TAKEAWAY",
      defaultBoxFee: 0,
      defaultDeliveryFee: 0,
      opensAt: "00:00",
      closesAt: "00:00",
    },
    actorId,
  );
  assert.equal(legacy.automaticKitchen, false);
  assert.equal(legacy.acceptCash, false);
  await saveOrderingSettings({ ...defaults, version: legacy.version }, actorId);
  for (const orderId of [old, id])
    await addOrderItem(orderId, { type: "MENU_ITEM", menuItemId: prepared, quantity: 1 }, actorId);
  assert.equal(await prisma.printJob.count({ where: { orderId: old } }), 2);
  assert.equal(await prisma.printJob.count({ where: { orderId: id } }), 0);
  assert.equal(await prisma.kitchenTicket.count({ where: { orderId: id } }), 0);
  assert.equal((await getOrderGroupPaymentReview(id)).totalAmount, 100);
});

test("a payment method cannot be withdrawn mid-split, and old shares stay collectible", async () => {
  const id = await sale([merchandise]);
  async function collect(amount: number) {
    const review = await getOrderGroupPaymentReview(id);
    return collectShare(
      id,
      {
        requestId: randomUUID(),
        previousId: review.split?.tenders[review.split.tenders.length - 1]?.id ?? null,
        version: review.discountVersion!,
        amount,
        share: { mode: "CUSTOM" },
        tender: { method: "PROMPTPAY", verified: true },
      },
      actorId,
    );
  }
  await collect(20);
  const defaults = await getOrderingSettings();
  await assert.rejects(
    saveOrderingSettings({ ...defaults, acceptPromptPay: false }, actorId),
    /split payments/,
  );
  assert.equal((await getOrderGroupPaymentReview(id)).split?.remaining, 30);
  await collect(30);
  const settings = await saveOrderingSettings({ ...defaults, acceptPromptPay: false }, actorId);
  const next = await sale([merchandise]);
  await assert.rejects(
    confirmOrderGroupPayment({ orderIds: [next], paymentMethod: "PROMPTPAY" }, actorId),
    /no longer available/,
  );
  await confirmOrderGroupPayment(
    { orderIds: [next], paymentMethod: "CASH", receivedAmount: 50 },
    actorId,
  );
  await saveOrderingSettings({ ...defaults, version: settings.version }, actorId);
});

test("archiving a category blocks stale carts and later additions but keeps the old bill", async () => {
  const orderId = await sale([merchandise]);
  const stock = () =>
    prisma.menuItem.findMany({
      where: { categoryId },
      orderBy: { id: "asc" },
      select: { id: true, stock: true },
    });
  const before = await stock();
  try {
    await prisma.category.update({ where: { id: categoryId }, data: { isActive: false } });
    for (const menuItemId of [prepared, merchandise]) {
      assert.equal(
        (await getCustomerMenu()).items.some((item) => item.id === menuItemId),
        false,
      );
      await assert.rejects(sale([menuItemId]), /Catalog changed/);
      await assert.rejects(
        addOrderItem(orderId, { type: "MENU_ITEM", menuItemId, quantity: 1 }, actorId),
        /not available|not found/,
      );
    }
    assert.deepEqual(await stock(), before);
    assert.equal((await getOrderGroupPaymentReview(orderId)).totalAmount, 50);
  } finally {
    await prisma.category.update({ where: { id: categoryId }, data: { isActive: true } });
  }
});

for (const profile of ["restaurant", "cafe", "retail", "mixed"] as const) {
  test(profile + " suggestion preserves operator choices and routes a sale correctly", async () => {
    const before = await getOrderingSettings();
    const settings = await saveOrderingSettings(
      { ...before, ...WORKFLOW_SUGGESTIONS[profile] },
      actorId,
    );
    const saved = await getOrderingSettings();
    for (const key of [
      "acceptCash",
      "acceptPromptPay",
      "printReceiptByDefault",
      "defaultBoxFee",
      "defaultDeliveryFee",
      "opensAt",
      "closesAt",
    ] as const)
      assert.equal(saved[key], before[key], key);
    assert.equal(saved.defaultOrderType, profile === "restaurant" ? "DINE_IN" : "TAKEAWAY");
    assert.equal(saved.stockedProductDefault, profile === "retail");
    assert.equal(saved.tableOrdering, profile === "restaurant" || profile === "mixed");
    assert.equal(saved.automaticKitchen, profile !== "retail");
    const products = profile === "mixed" ? [true, false] : [profile !== "retail"];
    const ids: string[] = [];
    for (const sendToKitchen of products) {
      const id = randomUUID();
      await prisma.menuItem.create({
        data: {
          id,
          categoryId,
          sku: id,
          nameEn: id,
          nameMy: "Test",
          nameTh: "Test",
          price: 50,
          hasStockTracking: true,
          stock: 2,
          sendToKitchen,
        },
      });
      ids.push(id);
    }
    const orderId = await sale(ids, settings.defaultOrderType === "DINE_IN");
    const where = { orderId };
    const tickets = await prisma.kitchenTicket.count({ where });
    const jobs = await prisma.printJob.count({ where: { orderId, printType: "KITCHEN" } });
    assert.equal(tickets + jobs, profile === "retail" ? 0 : 1);
    assert.equal(await prisma.menuItem.count({ where: { id: { in: ids }, stock: 1 } }), ids.length);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    assert.equal(order.tableId, profile === "restaurant" ? tableId : null);
    assert.equal(Number(order.grandTotal), ids.length * 50);
  });
}

test("changing to retail and back preserves an unpaid table, preparation jobs and sale history", async () => {
  const initial = await getOrderingSettings();
  const restaurant = await saveOrderingSettings(
    { ...initial, ...WORKFLOW_SUGGESTIONS.restaurant },
    actorId,
  );
  const id = randomUUID();
  await prisma.menuItem.create({
    data: {
      id,
      categoryId,
      sku: id,
      nameEn: id,
      nameMy: "Test",
      nameTh: "Test",
      price: 25,
      hasStockTracking: true,
      stock: 3,
      sendToKitchen: true,
    },
  });
  const orderId = await sale([id], true);
  const snapshot = async () => ({
    bill: await getOrderGroupPaymentReview(orderId),
    jobs: await prisma.printJob.findMany({ where: { orderId } }),
    costs: await prisma.costSnapshot.findMany({ where: { orderItem: { orderId } } }),
    product: await prisma.menuItem.findUniqueOrThrow({ where: { id } }),
    table: await prisma.table.findUniqueOrThrow({ where: { id: tableId } }),
  });
  const before = await snapshot();
  assert.equal(before.product.stock, 2);
  assert.equal(before.jobs.length, 1);
  assert.equal(before.costs.length, 1);
  const retail = await saveOrderingSettings(
    { ...restaurant, ...WORKFLOW_SUGGESTIONS.retail },
    actorId,
  );
  await assert.rejects(
    saveOrderingSettings({ ...restaurant, ...WORKFLOW_SUGGESTIONS.cafe }, actorId),
    /Another administrator/,
  );
  const setup = await getShopSetup();
  assert.equal(setup.workflow, "retail");
  assert.equal(setup.tables, null);
  assert.equal(setup.kitchen, null);
  assert.ok(setup.handoff.unpaidDineIn >= 1);
  assert.ok(setup.handoff.kitchenPrints >= 1);
  assert.deepEqual(await snapshot(), before);
  const { previousSettings } = await getAdminOrderingSettings();
  assert.ok(previousSettings);
  assert.deepEqual(previousSettings, restaurant);
  const restored = await saveOrderingSettings(
    { ...previousSettings, version: retail.version },
    actorId,
  );
  assert.equal((await getShopSetup()).workflow, "restaurant");
  assert.deepEqual(await snapshot(), before);
  await saveOrderingSettings({ ...initial, version: restored.version }, actorId);
});

test("deleting a table cannot separate unpaid orders, including a legacy completed balance", async () => {
  const table = await createTable({ name: randomUUID(), availabilityMode: "MANUAL_OPEN" });
  const ids = [randomUUID(), randomUUID()];
  try {
    await prisma.order.createMany({
      data: ids.map((id) => ({
        id,
        orderNumber: id,
        orderType: "DINE_IN" as const,
        tableId: table.id,
        subtotal: 20,
        grandTotal: 20,
      })),
    });
    await assert.rejects(deleteTable(table.id, actorId), /unpaid/i);
    assert.equal((await getOrderGroupPaymentReview(ids[0]!)).totalAmount, 40);
    await prisma.order.updateMany({ where: { tableId: table.id }, data: { status: "COMPLETED" } });
    await assert.rejects(deleteTable(table.id, actorId), /unpaid/i);
    await prisma.order.updateMany({ where: { tableId: table.id }, data: { status: "OPEN" } });
    await confirmOrderGroupPayment(
      { orderIds: ids, paymentMethod: "CASH", receivedAmount: 40, expectedTotal: 40 },
      actorId,
    );
    await deleteTable(table.id, actorId);
    assert.equal((await receiptHistory(ids[0]!, true)).documents[0]?.amount, 4000);
  } finally {
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.table.deleteMany({ where: { id: table.id } });
  }
});
