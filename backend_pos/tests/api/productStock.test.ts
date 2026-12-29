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
async function product(stock: number) {
  const result = await call("menu", {
    categoryId,
    sku: randomUUID(),
    nameEn: "Stock test",
    price: 10,
    stock,
    initialStock: 25,
    hasStockTracking: true,
    sendToKitchen: false,
  });
  assert.equal(result.status, 201, result.message);
  return result.data as { id: string; sku: string; stock: number; updatedAt: string };
}
const line = (item: Awaited<ReturnType<typeof product>>, quantity: number) => ({
  menuItemId: item.id,
  sku: item.sku,
  expectedStock: item.stock,
  expectedUpdatedAt: item.updatedAt,
  quantity,
});
const adjustments = "product-stock/adjustments";
const history = (id: string) => call("product-stock/movements?itemId=" + id);
const current = (id: string) => prisma.menuItem.findUniqueOrThrow({ where: { id } });

test("counts are admin-only, preserve targets, include zeroes and replay once", async () => {
  const a = await product(8),
    b = await product(0),
    c = await product(1);
  const count = {
    reference: randomUUID(),
    kind: "COUNT",
    lines: [line(a, 0), line(b, 5), line(c, 1)],
  };
  assert.equal((await call("product-stock", undefined, "GET", "WAITER")).status, 403);
  assert.equal((await call("product-stock/movements", undefined, "GET", "WAITER")).status, 403);
  assert.equal((await call(adjustments, count, "POST", "WAITER")).status, 403);
  const list = await call("product-stock");
  assert.equal(list.data.find((row: any) => row.id === a.id).updatedAt, a.updatedAt);
  assert.equal(
    (await call(adjustments, { ...count, lines: [line(a, 4), line(a, 6)] })).status,
    400,
  );
  const result = await Promise.all([
    call(adjustments, count),
    call(adjustments, { ...count, reference: count.reference.toUpperCase() }),
  ]);
  assert.deepEqual(result.map((r) => r.status).sort(), [200, 201]);
  assert.equal((await current(a.id)).isAvailable, false);
  assert.equal((await current(b.id)).isAvailable, true);
  assert.equal((await current(b.id)).initialStock, 25);
  assert.equal((await call(adjustments, { ...count, lines: [line(c, 3)] })).status, 409);
  const log = await history(c.id);
  assert.deepEqual(
    log.data.rows.map((row: any) => [row.kind, row.before, row.after]),
    [
      ["COUNT", 1, 1],
      ["OPENING", null, 1],
    ],
  );
  assert.equal(
    (await call("product-stock/movements?q=" + count.reference + "&kind=COUNT")).data.rows.length,
    3,
  );
  assert.equal((await call("menu/" + a.id)).data.stockMovements, undefined);
});

test("damage and loss never overdraw, and a stale count rolls back every line", async () => {
  const a = await product(5),
    b = await product(6);
  const damage = { reference: randomUUID(), kind: "DAMAGE", lines: [line(a, 2), line(b, 7)] };
  assert.equal((await call(adjustments, damage)).status, 409);
  assert.equal((await current(a.id)).stock, 5);
  assert.equal((await call(adjustments, { ...damage, lines: [line(a, 0)] })).status, 400);
  assert.equal((await call(adjustments, { ...damage, lines: [line(a, 1.5)] })).status, 400);
  assert.equal((await call(adjustments, { ...damage, lines: [line(b, 2)] })).status, 201);
  const stale = await call(adjustments, {
    reference: randomUUID(),
    kind: "COUNT",
    lines: [line(a, 1), line(b, 5)],
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.code, "COUNT_CHANGED");
  assert.equal((await current(a.id)).stock, 5);
  assert.equal((await current(b.id)).stock, 4);
  assert.equal(
    (await call(adjustments, { reference: randomUUID(), kind: "LOSS", lines: [line(a, 5)] }))
      .status,
    201,
  );
  assert.equal((await current(a.id)).stock, 0);
  assert.equal((await current(a.id)).isAvailable, false);
  assert.equal((await history(a.id)).data.rows.length, 2);
});

test("movement history reconciles repeat sale lines, cancellation, staff use and delivery", async () => {
  const item = await product(5);
  const sale = await call("orders/manual", {
    orderType: "TAKEAWAY",
    customerName: "Stock test",
    items: [1, 2].map((quantity) => ({ menuItemId: item.id, quantity })),
  });
  assert.equal(sale.status, 201, sale.message);
  assert.equal((await call("orders/" + sale.data.id + "/cancel", {}, "PATCH")).status, 200);
  assert.equal((await call("orders/" + sale.data.id + "/cancel", {}, "PATCH")).status, 200);
  const staff = await call("dish-adjustments", { menuItemId: item.id, quantity: 5 });
  assert.equal(staff.status, 201);
  assert.equal((await current(item.id)).isAvailable, false);
  assert.equal((await call("dish-adjustments/" + staff.data.id, undefined, "DELETE")).status, 200);
  assert.equal((await current(item.id)).isAvailable, true);
  const receipt = { reference: "TEST-001", quantity: 1, sku: item.sku };
  await call("menu/" + item.id + "/receipts", receipt);
  await call("menu/" + item.id + "/receipts", receipt);
  const log = (await history(item.id)).data.rows;
  assert.deepEqual(
    log.map((row: any) => [row.kind, row.before, row.after]),
    [
      ["STOCK_RECEIVED", 5, 6],
      ["STAFF_REVERSAL", 0, 5],
      ["STAFF_USE", 5, 0],
      ["CANCELLATION", 2, 5],
      ["SALE", 4, 2],
      ["SALE", 5, 4],
      ["OPENING", null, 5],
    ],
  );
  const next = await call("product-stock/movements?itemId=" + item.id + "&beforeId=" + log[4].id);
  assert.equal(next.data.rows.length, 2);
  assert.equal(
    (await call(adjustments, { kind: "COUNT", reference: randomUUID(), lines: [line(item, 11)] }))
      .status,
    409,
  );
});

test("two competing adjustments to the same snapshot cannot both post", async () => {
  const item = await product(4);
  const results = await Promise.all(
    [1, 2].map((quantity) =>
      call(adjustments, {
        reference: randomUUID(),
        kind: "LOSS",
        lines: [line(item, quantity)],
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const winner = results.findIndex((r) => r.status === 201);
  assert.equal((await current(item.id)).stock, 4 - (winner + 1));
  const log = (await history(item.id)).data.rows;
  assert.equal(log.length, 2);
  assert.equal(log[0].kind, "LOSS");
  assert.equal(log[0].actorId, undefined);
  assert.equal(
    (
      await call(adjustments, {
        reference: randomUUID(),
        kind: "COUNT",
        lines: [line(item, 2)],
        actorId: randomUUID(),
      })
    ).status,
    400,
  );
});

test("undoing untracked staff use never creates stock when tracking starts later", async () => {
  const item = (
    await call("menu", { categoryId, nameEn: "Untracked", price: 25, hasStockTracking: false })
  ).data;
  const use = await call("dish-adjustments", { menuItemId: item.id, quantity: 3 });
  assert.equal(use.status, 201);
  await prisma.menuItem.update({
    where: { id: item.id },
    data: { hasStockTracking: true, stock: 8 },
  });
  assert.equal((await call("dish-adjustments/" + use.data.id, undefined, "DELETE")).status, 200);
  assert.equal((await current(item.id)).stock, 8);
  assert.equal((await history(item.id)).data.rows.length, 0);
});

test("daily options follow sold-out and restored stock for staff use and counts", async (t) => {
  const item = await product(1);
  await prisma.menuItem.update({ where: { id: item.id }, data: { isDailyItem: true } });
  const names = { nameEn: randomUUID(), nameTh: "Test", nameMy: "Test" };
  const group = await prisma.modifierGroup.create({
    data: { ...names, options: { create: { ...names, linkedMenuItemId: item.id } } },
  });
  t.after(async () => {
    await prisma.modifierGroup.delete({ where: { id: group.id } });
  });
  const active = async () =>
    (await prisma.modifierOption.findUniqueOrThrow({ where: { linkedMenuItemId: item.id } }))
      .isActive;
  const use = await call("dish-adjustments", { menuItemId: item.id, quantity: 1 });
  assert.equal(use.status, 201);
  assert.equal(await active(), false);
  assert.equal((await call("dish-adjustments/" + use.data.id, undefined, "DELETE")).status, 200);
  assert.equal(await active(), true);
  const count = async (quantity: number) => {
    const fresh = (await call("product-stock")).data.find((row: any) => row.id === item.id);
    assert.equal(
      (
        await call(adjustments, {
          kind: "COUNT",
          reference: randomUUID(),
          lines: [line(fresh, quantity)],
        })
      ).status,
      201,
    );
  };
  await count(0);
  assert.equal(await active(), false);
  await count(2);
  assert.equal(await active(), true);
});
