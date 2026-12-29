import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { before, after } from "node:test";
import { prisma } from "../../src/config/prisma";
import { getReplenishment } from "../../src/services/replenishment.service";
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
  await prisma.purchaseOrder.deleteMany({ where: { actorId } });
  await prisma.supplier.deleteMany({ where: { nameKey: actorId } });
  await prisma.orderIdempotencyKey.deleteMany({ where: { orderId } });
  await prisma.order.deleteMany({ where: { id: orderId } });
  await prisma.menuItem.deleteMany({ where: { categoryId } });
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
const path = "product-stock/replenishment";
const product = (options = {}) =>
  prisma.menuItem.create({
    data: {
      categoryId,
      sku: randomUUID(),
      nameEn: "Stock plan",
      nameMy: "Test",
      nameTh: "Test",
      price: 10,
      stock: 2,
      initialStock: 15,
      hasStockTracking: true,
      sendToKitchen: false,
      ...options,
    },
  });
type Item = Awaited<ReturnType<typeof product>>;
const report = async () => {
  const result = await call(path);
  assert.equal(result.status, 200, result.message);
  return (item: Item) => result.data.products.find((p: any) => p.id === item.id);
};
const supplier = () =>
  prisma.supplier.upsert({
    where: { nameKey: actorId },
    update: { isActive: true },
    create: { name: "Supply", nameKey: actorId },
  });
const beforeWindow = new Date(Date.now() - 40 * 86400000);

test("planning restricts access and prices only active tracked stock using the latest exact receipt", async () => {
  assert.equal((await call(path, undefined, "GET", "WAITER")).status, 403);
  const inactive = await product({ isActive: false }),
    untracked = await product({ hasStockTracking: false });
  const a = await product(),
    b = await product({ sku: null, sendToKitchen: true }),
    c = await product(),
    empty = await product({ stock: 0 });
  const contact = await supplier();
  async function receipt(item: Item, unitCost: number | null, createdAt: Date, sku = item.sku) {
    await prisma.productReceipt.create({
      data: {
        menuItemId: item.id,
        itemName: item.nameEn,
        reference: randomUUID(),
        quantity: 1,
        sku,
        unitCost,
        actorId,
        createdAt,
        supplierId: contact.id,
      },
    });
  }
  await receipt(a, 7.65, beforeWindow);
  await receipt(a, 77, new Date(), "OLD");
  await receipt(b, 0, new Date());
  await receipt(c, 8, beforeWindow);
  await receipt(c, null, new Date());
  const row = await report();
  assert.equal(row(inactive), undefined);
  assert.equal(row(untracked), undefined);
  assert.equal(row(a).stockValue, "15.30");
  assert.equal(row(a).supplierId, contact.id);
  assert.equal(row(b).sendToKitchen, true);
  assert.equal(row(b).unitCost, "0.00");
  assert.equal(row(c).stockValue, null);
  assert.equal(row(empty).stockValue, "0.00");
  await prisma.supplier.update({ where: { id: contact.id }, data: { isActive: false } });
  const archived = (await report())(a);
  assert.equal(archived.supplierId, null);
  assert.equal(archived.unitCost, "7.65");
});

test("slow flags require stock history and use only tracked, active, paid lines for the current SKU", async () => {
  const a = await product(),
    b = await product({ sku: null }),
    newItem = await product(),
    unavailable = await product({ isAvailable: false }),
    out = await product();
  const yesterday = new Date(Date.now() - 86400000);
  for (const item of [a, b, out, unavailable]) {
    await prisma.productMovement.create({
      data: {
        menuItemId: item.id,
        itemName: item.nameEn,
        sku: item.sku,
        kind: "OPENING",
        after: 2,
        createdAt: beforeWindow,
      },
    });
  }
  await prisma.productMovement.create({
    data: {
      menuItemId: out.id,
      itemName: out.nameEn,
      sku: out.sku,
      kind: "RESTOCKED",
      before: 0,
      after: 2,
      createdAt: yesterday,
    },
  });
  async function sale(item: Item, order = {}, line = {}) {
    await prisma.order.create({
      data: {
        orderNumber: randomUUID(),
        orderType: "TAKEAWAY",
        subtotal: 10,
        grandTotal: 10,
        paymentStatus: "PAID",
        paidAt: yesterday,
        ...order,
        items: {
          create: {
            menuItemId: item.id,
            soldSku: item.sku,
            quantity: 1,
            trackedAtSale: true,
            unitPrice: 10,
            lineTotal: 10,
            ...line,
          },
        },
      },
    });
  }
  // The test deployment uses Bangkok time. Check both midnights, including
  // a leap day and payments made on a different date than order creation.
  const boundary = await product();
  const start = new Date("2060-02-01T00:00:00+07:00");
  const today = new Date("2060-03-02T00:00:00+07:00");
  await sale(boundary, { paidAt: new Date(start.getTime() - 1) }, { quantity: 8 });
  await sale(boundary, { paidAt: start }, { quantity: 2 });
  await sale(boundary, { paidAt: new Date(today.getTime() - 1) }, { quantity: 3 });
  await sale(boundary, { paidAt: today }, { quantity: 9 });
  const snapshot = await getReplenishment(today);
  assert.equal(snapshot.start, "2060-02-01");
  assert.equal(snapshot.end, "2060-03-01");
  assert.equal(snapshot.products.find((p) => p.id === boundary.id)?.unitsSold, 5);

  await sale(out, {}, { quantity: 3 });
  await sale(a);
  await sale(a, { paymentStatus: "UNPAID" });
  await sale(a, { status: "CANCELLED" });
  await sale(a, { paidAt: beforeWindow });
  await sale(a, { paidAt: new Date() });
  await sale(a, {}, { soldSku: "OTHER" });
  await sale(a, {}, { status: "CANCELLED" });
  await sale(a, {}, { trackedAtSale: false });
  await sale(b, { paidAt: null, createdAt: yesterday }, { quantity: 2 });
  const row = await report();
  assert.equal(row(a).unitsSold, 1);
  assert.equal(row(a).slowMoving, true);
  assert.equal(row(b).unitsSold, 2);
  assert.deepEqual(row(b).forecast, {
    status: "ready",
    daysLeft: 30,
    leadDays: null,
    observationDays: 30,
  });
  assert.equal(row(newItem).forecast.status, "insufficient");
  assert.equal(row(unavailable).forecast.status, "paused");
  assert.equal(row(out).forecast.status, "stockout");
  assert.equal(row(out).forecast.daysLeft, 20);
  for (const item of [b, newItem, out, unavailable]) assert.equal(row(item).slowMoving, false);
});

test("concurrent drafts reserve incoming units once and stale lines roll back the full purchase", async () => {
  const a = await product(),
    b = await product();
  const contact = await supplier();
  const line = (item: Item) => ({
    menuItemId: item.id,
    sku: item.sku,
    quantity: 13,
    unitCost: 3.5,
    expected: {
      stock: item.stock,
      onOrder: 0,
      initialStock: item.initialStock,
      updatedAt: item.updatedAt,
    },
  });
  const purchase = (...items: Item[]) =>
    call("purchase-orders", {
      supplierId: contact.id,
      reference: randomUUID(),
      lines: items.map(line),
    });
  const attempts = await Promise.all([purchase(a), purchase(a)]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409]);
  assert.equal(attempts.find((r) => r.status === 409).code, "REPLENISHMENT_CHANGED");
  const opened = attempts.find((r) => r.status === 201).data;
  const snapshot = await report();
  assert.equal(snapshot(a).onOrder, 13);
  assert.equal(snapshot(a).stock, 2);
  assert.equal((await purchase(b, a)).status, 409);
  assert.equal((await report())(b).onOrder, 0);
  assert.equal(
    (
      await call("purchase-orders/lines/" + opened.lines[0].id + "/receipts", {
        quantity: 4,
        reference: randomUUID(),
        expectedReceived: 0,
      })
    ).status,
    201,
  );
  const partial = (await report())(a);
  assert.equal(partial.onOrder, 9);
  assert.equal(partial.stock, 6);
  assert.equal(partial.stockValue, "21.00");
  assert.equal(
    (await call("purchase-orders/" + opened.id + "/close", { expectedReceived: 4 })).status,
    200,
  );
  assert.equal((await report())(a).onOrder, 0);
  assert.equal((await purchase(a)).status, 409);
});

test("dashboard product alert matches the catalog threshold independently of ingredients", async () => {
  const count = (
    await prisma.menuItem.findMany({
      where: { isActive: true, hasStockTracking: true, stock: { not: null } },
    })
  ).filter((p) => p.stock! <= (p.initialStock ? Math.ceil(p.initialStock * 0.2) : 5)).length;
  await product({ initialStock: 11, stock: 3 });
  await product({ initialStock: 11, stock: 4 });
  await product({ initialStock: null, stock: 5 });
  await product({ initialStock: null, stock: 6 });
  await product({ stock: 0, isAvailable: false });
  await product({ stock: 0, isActive: false });
  await product({ stock: 0, hasStockTracking: false });
  const summary = await call("dashboard/summary");
  assert.equal(summary.status, 200);
  assert.equal(summary.data.lowProductCount, count + 3);
});

test("purchasing compares adjacent shop periods and times whole orders only once", async () => {
  const contact = await supplier();
  const a = await product(),
    b = await product();
  const today = new Date("2060-03-02T00:00:00+07:00");
  const first = new Date("2060-02-01T00:00:00+07:00");
  const prior = new Date("2060-01-02T00:00:00+07:00");
  const day = 86400000;
  async function purchase(createdAt: Date, receipts: number[], closed = false, extra = false) {
    const order = await prisma.purchaseOrder.create({
      data: {
        createdAt,
        supplierId: contact.id,
        supplierName: contact.name,
        actorId,
        reference: randomUUID(),
        closedAt: closed ? today : null,
        lines: {
          create: (extra ? [a, b] : [a]).map((item) => ({
            menuItemId: item.id,
            sku: item.sku,
            itemName: item.nameEn,
            quantity: 4,
            received: item === b ? 4 : receipts.length * 2,
            unitCost: 4.25,
          })),
        },
      },
      include: { lines: true },
    });
    for (const line of order.lines) {
      const second = line.menuItemId === b;
      for (const delay of second ? [1] : receipts) {
        await prisma.productReceipt.create({
          data: {
            actorId,
            sku: line.sku,
            menuItemId: line.menuItemId,
            itemName: line.itemName,
            purchaseLineId: line.id,
            quantity: second ? 4 : 2,
            reference: randomUUID(),
            unitCost: line.unitCost,
            supplierId: contact.id,
            createdAt: new Date(createdAt.getTime() + delay * day),
          },
        });
      }
    }
  }
  await purchase(new Date(prior.getTime() - 1), []);
  await purchase(prior, [0, 0]);
  await purchase(first, [1, 5], false, true);
  await purchase(new Date(first.getTime() + 1), [2], true);
  await purchase(new Date(today.getTime() - 1), []);
  await purchase(today, []);
  const snapshot = await getReplenishment(today);
  assert.equal(snapshot.purchasing.previousStart, "2060-01-02");
  assert.equal(snapshot.purchasing.previousEnd, "2060-01-31");
  const stats = snapshot.purchasing.suppliers.find((s) => s.id === contact.id);
  assert.deepEqual(stats, {
    id: contact.id,
    name: contact.name,
    isActive: true,
    previousOrders: 1,
    previousUnits: 4,
    previousValue: "17.00",
    currentOrders: 3,
    currentUnits: 16,
    currentValue: "68.00",
    receivedUnits: 14,
    closedShortUnits: 2,
    openUnits: 4,
    completedOrders: 2,
    timedOrders: 2,
    averageDays: 2.5,
  });
  assert.equal(snapshot.products.find((p) => p.id === a.id)?.forecast.leadDays, 3);
  await prisma.supplier.update({ where: { id: contact.id }, data: { isActive: false } });
  const archived = await getReplenishment(today);
  assert.equal(archived.purchasing.suppliers.find((s) => s.id === contact.id)?.isActive, false);
  assert.equal(archived.products.find((p) => p.id === a.id)?.forecast.leadDays, null);
});
