import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import { DEFAULT_SHOP_PROFILE } from "../../src/config/shopDefaults";
import { signToken } from "../../src/utils/jwt";
import { shiftDateLabel, shopDateLabel } from "../../src/utils/shopCalendar";
import { getReportInsights } from "../../src/services/reportInsights.service";
import { receiptHistory } from "../../src/services/receipt.service";
import { startTestServer } from "../helpers/httpTestServer";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

// One shared shift. Cash refunds of split shares post automatically. A retail
// payout needs a separate physical drawer entry. All amounts below are THB.
test("one business day reconciles table service, discounted variants and mixed counter sales", async () => {
  assertSafeTestDatabase();
  assert.equal(
    await prisma.cashShift.count({ where: { activeSlot: { not: null } } }),
    0,
    "Use an idle product test drawer",
  );
  const key = randomUUID(),
    staff = randomUUID(),
    tableId = randomUUID(),
    categoryId = randomUUID();
  const shop = { id: DEFAULT_SHOP_PROFILE.id };
  const original = await prisma.shopSettings.findUnique({
    where: shop,
    select: {
      kitchenMode: true,
      automaticKitchen: true,
      tableOrdering: true,
      acceptCash: true,
      acceptPromptPay: true,
      updatedAt: true,
    },
  });
  const server = await startTestServer();
  const admin = signToken({ sub: key, role: "ADMIN" });
  const waiter = signToken({ sub: staff, role: "WAITER" });
  async function api(
    path: string,
    body?: unknown,
    method = body ? "POST" : "GET",
    token = admin,
    requestId?: string,
  ) {
    const response = await fetch(server.baseUrl + "/api/v1/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: "Bearer " + token }),
        ...(requestId && { "Idempotency-Key": requestId }),
      },
      body: JSON.stringify(body),
    });
    const json = (await response.json()) as { data: any; message?: string };
    return { status: response.status, ...json };
  }
  async function ok(...args: Parameters<typeof api>) {
    const result = await api(...args);
    assert.ok(
      [200, 201].includes(result.status),
      args[0] + " " + result.status + " " + result.message,
    );
    return result.data;
  }
  const day = shopDateLabel(new Date());
  const range = { start: day, end: shiftDateLabel(day, 1) };
  const report = () => getReportInsights(range);
  const actorIds = { in: [key, staff] };
  const drawer = async () => (await ok("cash-shifts")).shift;
  const stock = async (id: string) =>
    (await prisma.menuItem.findUniqueOrThrow({ where: { id } })).stock;
  try {
    const settings = {
      kitchenMode: "PRINT" as const,
      automaticKitchen: true,
      tableOrdering: true,
      acceptCash: true,
      acceptPromptPay: true,
    };
    await prisma.shopSettings.upsert({
      where: shop,
      create: { ...shop, ...settings },
      update: settings,
    });
    await prisma.category.create({
      data: { id: categoryId, nameEn: key, nameTh: "Test", nameMy: "Test" },
    });
    await prisma.table.create({
      data: { id: tableId, name: key, availabilityMode: "MANUAL_OPEN" },
    });
    const drink = await ok("menu", {
      categoryId,
      nameEn: "Iced tea",
      price: 30.15,
      hasStockTracking: true,
      stock: 8,
      boxFeeEnabled: false,
      sendToKitchen: true,
    });
    const shoe = (size: string) =>
      ok("menu", {
        categoryId,
        nameEn: "Trail",
        price: 80,
        hasStockTracking: true,
        stock: 0,
        sendToKitchen: false,
        productCode: key,
        variantSize: size,
        sku: key + "-" + size,
        barcode: "4310" + size + key.slice(0, 6),
      });
    const a = await shoe("37"),
      b = await shoe("38");
    const unit = (item: { id: string }, quantity = 1) => ({ menuItemId: item.id, quantity });
    const receive = { sku: a.sku, reference: key, quantity: 4, unitCost: 31 };
    await ok("menu/" + a.id + "/receipts", receive);
    await ok("menu/" + a.id + "/receipts", receive);
    await ok("menu/" + b.id + "/receipts", { ...receive, sku: b.sku });
    assert.equal(await stock(a.id), 4);
    const before = await report();
    const open = { requestId: key, openingFloat: 100 };
    assert.equal((await api("cash-shifts", open, "POST", waiter)).status, 403);
    const shift = await ok("cash-shifts", open);
    assert.equal((await ok("cash-shifts", open)).id, shift.id);
    const drawerPath = "cash-shifts/" + shift.id;

    // A table QR retry, an additional order, an extra line and a repeated cancellation.
    const tableOrder = { orderNote: key, orderType: "DINE_IN", tableId, items: [unit(drink)] };
    const idempotencyKey = randomUUID();
    const first = await ok("orders", tableOrder, "POST", "", idempotencyKey);
    assert.equal((await ok("orders", tableOrder, "POST", "", idempotencyKey)).id, first.id);
    const second = await ok("orders/manual", tableOrder, "POST", waiter);
    const extra = await ok("orders/" + second.id + "/items", { type: "MENU_ITEM", ...unit(drink) });
    const added = extra.items.find((item: { id: string }) => item.id !== second.items[0].id);
    for (let n = 0; n < 2; n++)
      await ok("orders/" + second.id + "/items/cancel", { orderItemIds: [added.id] }, "PATCH");
    assert.equal(await stock(drink.id), 6);
    const split = "payments/" + first.id + "/split";
    const review = await ok("payments/" + second.id + "/review");
    assert.equal(review.totalAmount, 60.3);
    const portion = {
      requestId: randomUUID(),
      amount: 40.1,
      version: review.discountVersion,
      previousId: null,
      share: { mode: "CUSTOM" },
      tender: { method: "CASH", received: 50 },
    };
    const partial = await ok(split, portion, "POST", waiter);
    assert.equal((await drawer()).expectedCash, 140.1);
    assert.equal((await report()).summary.revenue, before.summary.revenue);
    const tender = partial.review.split.tenders[0];
    const finish = {
      ...portion,
      requestId: randomUUID(),
      previousId: tender.id,
      version: partial.review.discountVersion,
      amount: 20.2,
      tender: { method: "PROMPTPAY", verified: true },
    };
    const attempts = await Promise.all([api(split, finish), api(split, finish)]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await receiptHistory(second.id, true)).documents[0]?.amount, 6030);
    const cashShare = async () =>
      (await receiptHistory(second.id, true)).documents.find((doc) => doc.id === tender.id);
    const balance = (await cashShare())?.refundable;
    assert.equal(balance, 4010);
    const refund = {
      action: "REFUND",
      requestId: randomUUID(),
      tenderId: tender.id,
      amount: 10,
      expectedRemaining: balance / 100,
      reason: "Test",
      returned: true,
    };
    await ok(split + "/return", refund);
    assert.equal((await cashShare())?.refundable, 3010);
    assert.equal((await api(split + "/return", refund)).status, 409);
    assert.equal((await drawer()).expectedCash, 130.1);
    for (const order of [first, second])
      await ok("orders/" + order.id + "/status", { status: "COMPLETED" }, "PATCH");

    // Discount, payment with change, refund and equal-price exchange.
    const counter = { orderType: "TAKEAWAY", customerName: "Walk-in", orderNote: key };
    const sale = await ok("orders/manual", { ...counter, items: [unit(a, 2)] }, "POST", waiter);
    const line = sale.items[0];
    const pricing = await ok("payments/" + sale.id + "/review");
    await ok(
      "payments/" + sale.id + "/discount",
      {
        version: pricing.discountVersion,
        itemId: line.id,
        adjustment: { kind: "CUSTOM", reason: "Test", rule: { kind: "FIXED", value: 10 } },
      },
      "PATCH",
    );
    const payment = {
      orderIds: [sale.id],
      paymentMethod: "CASH",
      receivedAmount: 200,
      expectedTotal: 150,
    };
    const paid = await ok("payments/confirm", payment, "PATCH", waiter);
    assert.equal(paid.changeAmount, 50);
    assert.equal((await api("payments/confirm", payment, "PATCH", waiter)).status, 409);
    const url = "orders/" + sale.id + "/returns";
    const itemReturn = {
      itemId: line.id,
      quantity: 1,
      expectedReturned: 0,
      restock: true,
      replacementSku: null,
    };
    assert.equal(Number((await ok(url, itemReturn)).refund), 75);
    assert.equal((await api(url, itemReturn)).status, 409);
    assert.equal((await drawer()).expectedCash, 280.1);
    const payout = {
      requestId: randomUUID(),
      kind: "CASH_REFUND",
      revision: (await drawer()).revision,
      amount: 75,
      reason: "Retail payout",
    };
    const movement = await ok(drawerPath + "/movements", payout);
    assert.equal((await ok(drawerPath + "/movements", payout)).id, movement.id);
    assert.equal(
      Number((await ok(url, { ...itemReturn, expectedReturned: 1, replacementSku: b.sku })).refund),
      0,
    );
    assert.deepEqual([await stock(a.id), await stock(b.id)], [4, 3]);
    const counting = await drawer();

    // A sale on a second register invalidates the previous close snapshot.
    const mixed = await ok(
      "orders/manual",
      { ...counter, items: [unit(drink), unit(b)] },
      "POST",
      waiter,
    );
    const jobs = await prisma.printJob.findMany({
      where: { orderId: mixed.id, printType: "KITCHEN" },
    });
    assert.equal(jobs.length, 1);
    assert.deepEqual(
      (jobs[0]!.payload as { items: Array<{ menuItemId: string }> }).items.map((i) => i.menuItemId),
      [drink.id],
    );
    await ok(
      "payments/confirm",
      { orderIds: [mixed.id], paymentMethod: "PROMPTPAY", expectedTotal: 110.15 },
      "PATCH",
      waiter,
    );
    assert.equal((await receiptHistory(mixed.id, true)).documents[0]?.amount, 11015);
    assert.deepEqual([await stock(drink.id), await stock(b.id)], [5, 2]);
    assert.equal(
      (await api(drawerPath + "/close", { revision: counting.revision, countedCash: 205.1 }))
        .status,
      409,
    );
    const current = await drawer();
    assert.deepEqual(
      [current.cashSales, current.cashRefunds, current.promptPay, current.expectedCash],
      [190.1, 85, 130.35, 205.1],
    );
    const close = { revision: current.revision, countedCash: 205.1 };
    await ok(drawerPath + "/close", close);
    await ok(drawerPath + "/close", close);
    const history = await ok("cash-shifts?shiftId=" + shift.id);
    assert.equal(history.shift.variance, 0);
    assert.equal(history.movements.length, 6);
    const after = await report();
    for (const [field, amount] of Object.entries({
      revenue: 320.45,
      discounts: 10,
      refunds: 85,
      net_sales: 235.45,
      cash_sales: 190.1,
      bank_sales: 130.35,
      total_orders: 4,
    })) {
      const metric = field as keyof typeof after.summary;
      assert.equal(
        Math.round((Number(after.summary[metric]) - Number(before.summary[metric])) * 100),
        Math.round(amount * 100),
        field,
      );
    }
  } finally {
    await server.close();
    await prisma.cashMovement.deleteMany({ where: { shift: { openedBy: key } } });
    await prisma.cashShift.deleteMany({ where: { openedBy: key } });
    await prisma.auditEvent.deleteMany({ where: { actorId: actorIds } });
    await prisma.retailReturn.deleteMany({ where: { actorId: key } });
    await prisma.orderIdempotencyKey.deleteMany({ where: { order: { orderNote: key } } });
    await prisma.order.deleteMany({ where: { orderNote: key } });
    await prisma.productReceipt.deleteMany({ where: { actorId: key } });
    await prisma.menuItem.deleteMany({ where: { categoryId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.table.deleteMany({ where: { id: tableId } });
    if (original) await prisma.shopSettings.update({ where: shop, data: original });
    else await prisma.shopSettings.deleteMany({ where: shop });
    await prisma.$disconnect();
  }
});
