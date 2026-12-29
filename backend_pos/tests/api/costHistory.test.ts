import { wasteIngredient } from "../../src/services/inventory.service";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { before, after } from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

const actorId = randomUUID(),
  categoryId = randomUUID();
let server: TestServer;
before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
  await prisma.category.create({
    data: { id: categoryId, nameEn: categoryId, nameMy: "Test", nameTh: "Test" },
  });
});
after(async () => {
  assertSafeTestDatabase();
  const orders = await prisma.order.findMany({
    where: { items: { some: { menuItem: { categoryId } } } },
    select: { id: true },
  });
  const orderId = { in: orders.map((o) => o.id) };
  await prisma.auditEvent.deleteMany({ where: { actorId } });
  await prisma.productReceipt.deleteMany({ where: { actorId } });
  await prisma.orderIdempotencyKey.deleteMany({ where: { orderId } });
  await prisma.order.deleteMany({ where: { id: orderId } });
  await prisma.dishAdjustment.deleteMany({ where: { menuItem: { categoryId } } });
  await prisma.menuItem.deleteMany({ where: { categoryId } });
  const owned = { ingredient: { name: actorId } };
  await prisma.inventoryBatchUsage.deleteMany({ where: { inventoryBatch: owned } });
  await prisma.inventoryBatch.deleteMany({ where: owned });
  await prisma.inventoryTransaction.deleteMany({ where: owned });
  await prisma.ingredient.deleteMany({ where: { name: actorId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await server?.close();
  await prisma.$disconnect();
});
async function call(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  role: "ADMIN" | "WAITER" = "ADMIN",
) {
  const r = await fetch(server.baseUrl + "/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + signToken({ sub: actorId, role }),
    },
    body: JSON.stringify(body),
  });
  const json = (await r.json()) as any;
  return { status: r.status, ...json };
}
async function fixture(kitchen = true) {
  const item = await prisma.menuItem.create({
    data: {
      nameEn: actorId,
      nameMy: "Test",
      nameTh: "Test",
      categoryId,
      sku: randomUUID(),
      sendToKitchen: kitchen,
      price: 20,
      hasStockTracking: true,
      stock: 40,
    },
  });
  const ingredient = await prisma.ingredient.create({
    data: { name: actorId, unit: "g", current_stock: 10 },
  });
  if (kitchen) {
    await prisma.recipeItem.create({
      data: { ingredient_id: ingredient.id, menu_id: item.id, quantity: 1 },
    });
    for (const [amount, cost] of [
      [1, 2],
      [9, 5],
    ] as const) {
      await prisma.inventoryBatch.create({
        data: {
          ingredient_id: ingredient.id,
          original_quantity: amount,
          remaining_quantity: amount,
          unit_cost: cost,
          total_cost: cost * amount,
          purchased_at: new Date("2025-01-01"),
        },
      });
    }
  }
  return { item, ingredient };
}
async function history() {
  const response = await call("reports/insights?period=today");
  assert.equal(response.status, 200, response.message);
  return response.data.profitability.history;
}
const sale = async (id: string, qty: number[]) => {
  const r = await call("orders/manual", {
    orderType: "TAKEAWAY",
    customerName: "History",
    items: qty.map((quantity) => ({ menuItemId: id, quantity })),
  });
  assert.equal(r.status, 201, r.message);
  return r.data;
};
test("paid kitchen costs share FIFO batches within an order, freeze on entry and stay private", async () => {
  const { item, ingredient } = await fixture();
  const order = await sale(item.id, [1, 2]);
  assert.ok(!JSON.stringify(order).includes("costSnapshot"));
  assert.ok(!(await history()).dishes.some((r: any) => r.sku === item.sku));
  const costs = await prisma.costSnapshot.findMany({ where: { orderItem: { orderId: order.id } } });
  assert.equal(
    costs.reduce((a, c) => a + Number(c.totalCost), 0),
    12,
  );
  await prisma.inventoryBatch.updateMany({
    where: { ingredient_id: ingredient.id },
    data: { unit_cost: 7 },
  });
  const add = await call("orders/" + order.id + "/items", {
    type: "MENU_ITEM",
    menuItemId: item.id,
    quantity: 1,
  });
  assert.equal(add.status, 201, add.message);
  const payment = await call(
    "payments/confirm",
    { orderIds: [order.id], paymentMethod: "CASH", receivedAmount: 80, expectedTotal: 80 },
    "PATCH",
  );
  assert.equal(payment.status, 200, payment.message);
  await prisma.recipeItem.deleteMany({ where: { menu_id: item.id } });
  const report = await history();
  const row = report.dishes.find((r: any) => r.sku === item.sku);
  assert.equal(row.sales, 80);
  assert.equal(row.knownCost, 19);
  assert.equal(row.grossProfit, 61);
  assert.equal(row.marginPercent, 76.3);
  assert.equal(
    (await prisma.ingredient.findUniqueOrThrow({ where: { id: ingredient.id } })).current_stock,
    10,
  );
  assert.equal(
    (await call("reports/insights?period=today", undefined, "GET", "WAITER")).status,
    403,
  );
  const jobs = await prisma.printJob.findMany({ where: { orderId: order.id } });
  assert.ok(!JSON.stringify(jobs).includes("costSnapshot"));
});

test("an unpriced sale can proceed, missing history stays distinct and cancelled lines never contribute", async () => {
  const { item } = await fixture();
  const order = await sale(item.id, [12]);
  const snapshot = await prisma.costSnapshot.findFirstOrThrow({
    where: { orderItem: { orderId: order.id } },
  });
  assert.equal(snapshot.totalCost, null);
  assert.equal((await call("orders/" + order.id + "/cancel", {}, "PATCH")).status, 200);
  const paid = await sale(item.id, [12]);
  const payment = await call(
    "payments/confirm",
    { orderIds: [paid.id], paymentMethod: "CASH", receivedAmount: 240, expectedTotal: 240 },
    "PATCH",
  );
  assert.equal(payment.status, 200, payment.message);
  const read = async () => (await history()).dishes.find((p: any) => p.sku === item.sku);
  assert.equal((await read()).missingUnits, 12);
  assert.equal((await read()).grossProfit, null);
  await prisma.costSnapshot.deleteMany({ where: { orderItem: { orderId: paid.id } } });
  const legacy = await read();
  assert.equal(legacy.legacyUnits, 12);
  assert.equal(legacy.missingUnits, 0);
  assert.equal(legacy.grossProfit, null);
});

test("staff use reverses once, waste reconciles across batches and damage retries preserve receipt cost", async () => {
  const { item, ingredient } = await fixture();
  const value = async (kind: string) =>
    (await history()).summary.usage.find((p: any) => p.kind === kind)?.knownCost ?? 0;
  const base = await value("STAFF");
  const use = await call("dish-adjustments", { menuItemId: item.id, quantity: 2 });
  assert.equal(use.status, 201, use.message);
  assert.equal(await value("STAFF"), base + 7);
  assert.equal((await call("dish-adjustments/" + use.data.id, undefined, "DELETE")).status, 200);
  assert.equal(await value("STAFF"), base);
  assert.equal(await prisma.costSnapshot.count({ where: { adjustmentId: use.data.id } }), 0);
  const waste = await value("WASTE");
  await wasteIngredient({ ingredientId: ingredient.id, quantity: 2 });
  assert.equal(await value("WASTE"), waste + 7);
  const { item: shoe } = await fixture(false);
  const damage = await value("DAMAGE");
  await prisma.productReceipt.create({
    data: {
      actorId,
      menuItemId: shoe.id,
      itemName: shoe.nameEn,
      sku: shoe.sku,
      reference: randomUUID(),
      quantity: 2,
      unitCost: 4.75,
    },
  });
  const adjustment = {
    kind: "DAMAGE",
    reference: randomUUID(),
    lines: [
      {
        menuItemId: shoe.id,
        sku: shoe.sku,
        quantity: 2,
        expectedStock: 40,
        expectedUpdatedAt: shoe.updatedAt,
      },
    ],
  };
  const result = await call("product-stock/adjustments", adjustment);
  assert.equal(result.status, 201, result.message);
  assert.equal((await call("product-stock/adjustments", adjustment)).data.duplicate, true);
  await prisma.productReceipt.create({
    data: {
      actorId,
      menuItemId: shoe.id,
      itemName: shoe.nameEn,
      sku: shoe.sku,
      reference: randomUUID(),
      quantity: 2,
      unitCost: 9,
    },
  });
  assert.equal(await value("DAMAGE"), damage + 9.5);
});

test("a multi-line kitchen sale captures one private estimate per line and report reads agree", async (t) => {
  const { item } = await fixture();
  const started = performance.now();
  const order = await sale(item.id, Array(24).fill(1));
  const written = performance.now();
  const costs = await prisma.costSnapshot.findMany({ where: { orderItem: { orderId: order.id } } });
  assert.equal(costs.length, 24);
  assert.equal(costs.filter((c) => c.totalCost === null).length, 14);
  const reads = await Promise.all(Array.from({ length: 4 }, () => history()));
  assert.ok(reads.every((read) => !read.dishes.some((r: any) => r.sku === item.sku)));
  t.diagnostic(
    "24-line order " +
      Math.round(written - started) +
      " ms, four concurrent report reads including verification " +
      Math.round(performance.now() - written) +
      " ms",
  );
});
