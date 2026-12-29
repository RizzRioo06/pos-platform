import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { before, after } from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

const categoryId = randomUUID(),
  actorId = randomUUID(),
  supplierId = randomUUID();
const day = "2067-01-21",
  instant = new Date(day + "T05:00:00Z");
const names = { nameEn: categoryId, nameMy: "Test", nameTh: "Test" };
let server: TestServer;
before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
  await prisma.category.create({ data: { ...names, id: categoryId } });
  await prisma.supplier.create({ data: { id: supplierId, name: "Supplier", nameKey: actorId } });
});
after(async () => {
  assertSafeTestDatabase();
  await prisma.retailReturn.deleteMany({ where: { actorId } });
  await prisma.order.deleteMany({ where: { items: { some: { menuItem: { categoryId } } } } });
  await prisma.productReceipt.deleteMany({ where: { actorId } });
  await prisma.supplier.deleteMany({ where: { id: supplierId } });
  await prisma.menuItem.deleteMany({ where: { categoryId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await prisma.expense.deleteMany({ where: { title: { startsWith: actorId } } });
  await prisma.inventoryBatch.deleteMany({ where: { ingredient: { name: actorId } } });
  await prisma.ingredient.deleteMany({ where: { name: actorId } });
  await server?.close();
  await prisma.$disconnect();
});

async function request(date = day, role: "ADMIN" | "WAITER" = "ADMIN") {
  const response = await fetch(
    server.baseUrl + "/api/v1/reports/insights?period=custom&start=" + date + "&end=" + date,
    {
      headers: { Authorization: "Bearer " + signToken({ sub: actorId, role }) },
    },
  );
  const json = (await response.json()) as any;
  if (role === "WAITER") {
    assert.equal(response.status, 403);
    assert.equal(json.data?.profitability, undefined);
    return;
  }
  assert.equal(response.status, 200, json.message);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  return json.data;
}
const product = (options = {}) =>
  prisma.menuItem.create({
    data: { ...names, categoryId, sku: randomUUID(), sendToKitchen: false, price: 10, ...options },
  });

test("merchandise uses discounted sold snapshots, return dates and exchange costs, with admin-only access", async () => {
  await request(day, "WAITER");
  const item = await product();
  async function order(cost: number | null, sku: string, options = {}) {
    const result = await prisma.order.create({
      data: {
        orderNumber: randomUUID(),
        orderType: "TAKEAWAY",
        paymentStatus: "PAID",
        subtotal: 36,
        grandTotal: 36,
        paidAt: instant,
        ...options,
        items: {
          create: {
            menuItemId: item.id,
            soldNameEn: "Sold name",
            soldSku: sku,
            quantity: 4,
            unitPrice: 10,
            lineTotal: 36,
            discountAmount: 4,
            trackedAtSale: true,
            sendToKitchen: false,
            retailCost: { create: { unitCost: cost } },
          },
        },
      },
      include: { items: true },
    });
    return result.items[0]!.id;
  }
  const id = await order(5, item.sku!);
  await order(0, "FREE");
  await order(null, "MISSING");
  await order(99, item.sku!, { status: "CANCELLED" });
  await order(99, item.sku!, { paymentStatus: "UNPAID" });
  const returned = { actorId, orderItemId: id, quantity: 1, restocked: true, createdAt: instant };
  await prisma.retailReturn.createMany({
    data: [
      { ...returned, id: randomUUID(), refund: 9 },
      { ...returned, id: randomUUID(), refund: 0, replacementSku: "OTHER", replacementCost: 6.25 },
      {
        ...returned,
        id: randomUUID(),
        refund: 9,
        restocked: false,
        createdAt: new Date("2067-01-21T17:00:00Z"),
      },
    ],
  });
  const data = await request();
  const rows = data.profitability.merchandise;
  const row = rows.find((r: any) => r.sku === item.sku);
  assert.deepEqual(row, {
    name: "Sold name",
    sku: item.sku,
    sold: 4,
    restocked: 2,
    replacements: 1,
    netSales: 27,
    knownCost: 16.25,
    unknownUnits: 0,
    grossProfit: 10.75,
    marginPercent: 39.8,
  });
  assert.equal(rows.find((r: any) => r.sku === "FREE").marginPercent, 100);
  assert.equal(rows.find((r: any) => r.sku === "MISSING").grossProfit, null);
  assert.equal(data.summary.retail.estimatedGrossProfit, null);
  assert.equal(
    rows.reduce((n: number, r: any) => n + r.knownCost, 0),
    data.summary.retail.knownCost,
  );
  assert.equal(
    rows.reduce((n: number, r: any) => n + r.netSales, 0),
    data.summary.retail.sales,
  );
  const later = (await request("2067-01-22")).profitability.merchandise.find(
    (r: any) => r.sku === item.sku,
  );
  assert.equal(later.grossProfit, -9);
  assert.equal(later.knownCost, 0);
  assert.equal(later.marginPercent, null);
});

test("current one-portion recipe estimates consume oldest batches first without writing stock", async () => {
  const dish = await product({ sendToKitchen: true }),
    short = await product({ sendToKitchen: true }),
    blank = await product({ sendToKitchen: true });
  const ingredient = await prisma.ingredient.create({
    data: { name: actorId, unit: "kg", current_stock: 4 },
  });
  for (const [quantity, cost] of [
    [1, 2],
    [3, 4],
  ] as const)
    await prisma.inventoryBatch.create({
      data: {
        ingredient_id: ingredient.id,
        original_quantity: quantity,
        remaining_quantity: quantity,
        unit_cost: cost,
        total_cost: quantity * cost,
        purchased_at: instant,
      },
    });
  await prisma.recipeItem.createMany({
    data: [
      { ingredient_id: ingredient.id, menu_id: dish.id, quantity: 1.5 },
      { ingredient_id: ingredient.id, menu_id: short.id, quantity: 5 },
    ],
  });
  const rows = (await request()).profitability.recipes;
  const recipe = (sku: string | null) => rows.find((r: any) => r.sku === sku);
  assert.equal(recipe(dish.sku).cost, 4);
  assert.equal(recipe(dish.sku).marginPercent, 60);
  assert.equal(recipe(blank.sku).grossProfit, null);
  assert.equal(recipe(short.sku).cost, null);
  assert.equal(recipe(short.sku).missing, 1);
  assert.equal(
    (
      await prisma.inventoryBatch.aggregate({
        where: { ingredient_id: ingredient.id },
        _sum: { remaining_quantity: true },
      })
    )._sum.remaining_quantity,
    4,
  );
});

test("supplier comparisons respect identity, exact SKU, missing prices, zero bases and the shop day", async () => {
  const p = await product({ sku: null });
  async function delivery(
    cost: number | null,
    when: string,
    sku: string | null = null,
    source: string | null = supplierId,
  ) {
    await prisma.productReceipt.create({
      data: {
        actorId,
        menuItemId: p.id,
        itemName: "Variant",
        sku,
        supplierId: source,
        supplierName: "Original supplier",
        reference: randomUUID(),
        unitCost: cost,
        quantity: 1,
        createdAt: new Date(when),
      },
    });
  }
  await delivery(5, "2067-01-19T12:00Z");
  await delivery(18, "2067-01-20T15:00Z", "OLD");
  await delivery(27, "2067-01-20T16:00Z", null, null);
  await delivery(6.25, "2067-01-20T17:00Z");
  await delivery(12, "2067-01-21T17:00Z");
  const find = async () =>
    (await request()).profitability.supplierCosts.find((r: any) => r.supplierId === supplierId);
  const first = await find();
  assert.equal(first.supplier, "Original supplier");
  assert.equal(first.change, 1.25);
  assert.equal(first.percent, 25);
  await delivery(null, "2067-01-21T03:00Z");
  await delivery(0, "2067-01-21T04:00Z");
  assert.equal((await find()).change, null);
  await delivery(7, "2067-01-21T05:00Z");
  const latest = await find();
  assert.equal(latest.previousCost, 0);
  assert.equal(latest.change, 7);
  assert.equal(latest.percent, null);
});

test("expense comparison separates types, previous-only amounts and private notes", async () => {
  const row = { title: actorId, expense_date: instant, notes: "private supplier detail" };
  await prisma.expense.createMany({
    data: [
      { ...row, type: "OTHER", amount: 7.25 },
      { ...row, type: "OTHER", amount: 4.15 },
      { ...row, type: "INVENTORY", amount: 21 },
      { ...row, type: "OTHER", amount: 5, expense_date: new Date("2067-01-20T05:00Z") },
      {
        ...row,
        title: actorId + " prior",
        type: "OTHER",
        amount: 6,
        expense_date: new Date("2067-01-20T05:00Z"),
      },
    ],
  });
  const data = await request();
  const rows = data.profitability.expenses.filter((r: any) => r.title.startsWith(actorId));
  assert.deepEqual(
    rows.map((r: any) => [r.type, r.count, r.amount, r.previous]),
    [
      ["INVENTORY", 1, 21, 0],
      ["OTHER", 2, 11.4, 5],
      ["OTHER", 0, 0, 6],
    ],
  );
  assert.ok(!JSON.stringify(data.profitability).includes("private supplier detail"));
});
