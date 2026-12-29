import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

const actorId = randomUUID(),
  categoryId = randomUUID(),
  menuItemId = randomUUID();
const name = "Profile " + actorId,
  email = actorId + "@example.test";
const admin = signToken({ sub: actorId, role: "ADMIN" }),
  waiter = signToken({ sub: actorId, role: "WAITER" });
const ids: string[] = [];
let server: TestServer;
before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
  await prisma.category.create({
    data: { id: categoryId, nameEn: categoryId, nameMy: "Sample", nameTh: "Sample" },
  });
  await prisma.menuItem.create({
    data: {
      id: menuItemId,
      categoryId,
      nameEn: "Original name",
      nameMy: "Sample",
      nameTh: "Sample",
      price: 20,
      sendToKitchen: false,
    },
  });
});
after(async () => {
  assertSafeTestDatabase();
  const orderId = {
    in: (
      await prisma.order.findMany({
        where: {
          OR: [{ items: { some: { menuItemId } } }, { orderNumber: { startsWith: actorId } }],
        },
        select: { id: true },
      })
    ).map((o) => o.id),
  };
  await prisma.retailReturn.deleteMany({ where: { actorId } });
  await prisma.stripeRefund.deleteMany({ where: { payment: { orderId } } });
  await prisma.stripePayment.deleteMany({ where: { orderId } });
  await prisma.orderIdempotencyKey.deleteMany({ where: { orderId } });
  await prisma.order.deleteMany({ where: { id: orderId } });
  await prisma.customerProfile.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditEvent.deleteMany({ where: { actorId } });
  await prisma.menuItem.deleteMany({ where: { id: menuItemId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await server?.close();
  await prisma.$disconnect();
});
async function api(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  token = admin,
  key?: string,
) {
  const r = await fetch(server.baseUrl + "/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = (await r.json()) as any;
  if (path === "customers" && r.status === 201) ids.push(json.data.id);
  return { status: r.status, cache: r.headers.get("cache-control"), ...json };
}
const contact = { name, phone: null, email: null };
const ref = ({ id, version }: { id: string; version: number }) => ({ id, version });
const order = {
  orderType: "TAKEAWAY",
  customerName: "Walk-in",
  items: [{ menuItemId, quantity: 1 }],
};

test("directory is private, normalizes contact matches, allows namesakes and protects concurrent edits", async () => {
  assert.equal((await api("customers/search", {}, "POST", "")).status, 401);
  assert.equal((await api("customers", contact, "POST", waiter)).status, 403);
  for (const invalid of [
    { name: " " },
    { phone: "not a number" },
    { email: "bad" },
    { isActive: true },
  ])
    assert.equal((await api("customers", { ...contact, ...invalid })).status, 400);
  const first = await api("customers", {
    name: "  " + name + " ",
    phone: "+1 (202) 555-0101",
    email: email.toUpperCase(),
  });
  assert.equal(first.status, 201);
  assert.equal(first.data.email, email);
  assert.equal(first.data.name, name);
  assert.equal(first.data.phoneKey, undefined);
  assert.match(first.cache, /no-store/);
  assert.equal((await api("customers", { ...contact, email })).status, 409);
  assert.equal((await api("customers", { ...contact, phone: "12025550101" })).status, 409);
  for (const search of ["202 555", email.toUpperCase(), name.toLowerCase()]) {
    assert.equal((await api("customers/search", { search })).data.customers[0].id, first.data.id);
  }
  const path = "customers/" + first.data.id;
  assert.equal((await api(path, undefined, "GET", waiter)).status, 403);
  const edit = { name, phone: null, email, isActive: false, version: 1 };
  const edits = await Promise.all([api(path, edit, "PATCH"), api(path, edit, "PATCH")]);
  assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await api("customers/search", { search: email })).data.customers.length, 0);
  assert.equal(
    (await api("customers/search", { search: email, archived: true })).data.customers.length,
    1,
  );
  assert.equal(
    (await api("orders/manual", { ...order, customerProfile: { id: first.data.id, version: 2 } }))
      .status,
    409,
  );
  assert.equal(await prisma.order.count({ where: { items: { some: { menuItemId } } } }), 0);
  assert.equal((await api(path, { ...edit, version: 2, isActive: true }, "PATCH")).status, 200);
  assert.equal((await api("customers", contact)).status, 201);
  assert.equal((await api("customers/search", { search: name })).data.customers.length, 2);
});

test("manual order is atomic, retry-safe and private, link corrections never change the sale", async () => {
  const customer = ref((await api("customers", contact)).data);
  const payload = { ...order, customerProfile: customer },
    key = randomUUID();
  assert.equal((await api("orders", payload, "POST", "")).status, 403);
  assert.equal((await api("orders/manual", payload, "POST", waiter)).status, 403);
  const sale = await api("orders/manual", payload, "POST", admin, key);
  assert.equal(sale.status, 201, sale.message);
  assert(!JSON.stringify(sale).includes(customer.id));
  const id = sale.data.id;
  assert.equal((await api("orders/manual", payload, "POST", admin, key)).data.id, id);
  assert.equal((await api("orders/manual", order, "POST", admin, key)).status, 409);
  const linkPath = "customers/orders/" + id;
  assert.equal((await api(linkPath, undefined, "GET", waiter)).status, 403);
  const link = (await api(linkPath)).data;
  assert.equal(link.customer.id, customer.id);
  assert.equal((await api("customers/" + customer.id)).data.summary.orders, 0);
  const change = (expectedLinkId: string | null, next: unknown) =>
    api(linkPath, { expectedLinkId, customer: next }, "PUT");
  assert.equal((await change(link.id, { ...customer, version: 999 })).status, 409);
  assert.equal((await api(linkPath)).data.id, link.id);
  assert.equal((await change(link.id, null)).status, 200);
  const writes = await Promise.all([change(null, customer), change(null, customer)]);
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await change(link.id, null)).status, 409);
  const original = await prisma.order.findUniqueOrThrow({ where: { id } });
  assert.equal(original.customerName, "Walk-in");
  assert.equal(original.grandTotal.toNumber(), 20);
  const events = await prisma.auditEvent.findMany({ where: { actorId, entityType: "Customer" } });
  assert(!JSON.stringify(events).includes(email));
  assert(!JSON.stringify(events).includes(name));
  assert.equal(
    events.filter((e) => e.action === "ORDER_LINKED" && e.entityId === customer.id).length,
    2,
  );
});

test("history uses paid snapshots, handles ties, excludes cancellations and flags shared refunds without assigning them", async () => {
  const profile = (await api("customers", contact)).data;
  const path = "customers/" + profile.id;
  const paidAt = new Date(),
    billId = randomUUID();
  const rows = Array.from({ length: 22 }, (_, i) => ({
    id: randomUUID(),
    orderNumber: actorId + i,
    orderType: "DINE_IN" as const,
    grandTotal: 10.25,
    subtotal: 10.25,
    paidAt,
    paymentStatus: "PAID" as const,
    status: i === 21 ? ("CANCELLED" as const) : ("COMPLETED" as const),
    splitBillId: i < 2 ? billId : null,
  }));
  await prisma.order.createMany({ data: rows });
  await prisma.customerOrder.createMany({
    data: rows.map((o) => ({ orderId: o.id, customerId: profile.id })),
  });
  const item = await prisma.orderItem.create({
    data: {
      orderId: rows[2]!.id,
      menuItemId,
      soldNameEn: "At sale",
      soldSku: "SKU",
      unitPrice: 10.25,
      lineTotal: 10.25,
      quantity: 1,
    },
  });
  await prisma.retailReturn.create({
    data: {
      actorId,
      id: randomUUID(),
      orderItemId: item.id,
      quantity: 1,
      restocked: true,
      refund: 10.25,
    },
  });
  await prisma.splitTender.create({
    data: {
      billId,
      orderId: rows[0]!.id,
      method: "CASH",
      amount: 20.5,
      received: 21,
      requestId: randomUUID(),
      mode: "CUSTOM",
      position: 1,
      refunds: { create: { actorId, amount: 5, reason: "Test", requestId: randomUUID() } },
    },
  });
  await prisma.stripePayment.create({
    data: {
      id: randomUUID(),
      orderId: rows[3]!.id,
      amount: 1025,
      promptPay: false,
      expiresAt: paidAt,
      status: "PARTIALLY_REFUNDED",
      refunds: {
        create: ["succeeded", "pending"].map((status) => ({
          id: randomUUID(),
          amount: 125,
          status,
        })),
      },
    },
  });
  await api(path, { ...contact, isActive: false, version: 1 }, "PATCH");
  const first = await api(path);
  assert.equal(first.status, 200, first.message);
  assert.equal(first.data.summary.orders, 21);
  assert.equal(first.data.summary.gross, "215.25");
  assert.equal(first.data.purchases.length, 20);
  const second = await api(path + "?cursor=" + first.data.nextCursor);
  assert.equal(second.data.nextCursor, null);
  const all = [...first.data.purchases, ...second.data.purchases];
  assert.equal(new Set(all.map((p) => p.id)).size, 21);
  const find = (i: number) => all.find((p) => p.id === rows[i]!.id);
  assert.equal(find(21), undefined);
  assert.equal(find(0).sharedRefund, true);
  assert.equal(find(1).sharedRefund, true);
  assert.equal(Number(find(0).refund), 0);
  assert.equal(find(2).items[0].name, "At sale");
  assert.equal(Number(find(2).refund), 10.25);
  assert.equal(Number(find(3).refund), 1.25);
});
