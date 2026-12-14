import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { prisma } from "../../src/config/prisma";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";
import { createOrder } from "../../src/services/order.service";
import { validateCreateOrder } from "../../src/services/orderValidation.service";
import { signToken } from "../../src/utils/jwt";

// Strictly isolated investigation: no production URLs, fixture-prefix deletion,
// physical printing, socket clients, or production order numbers are used.
const url = new URL(process.env.DATABASE_URL || "postgresql://invalid/invalid");
const safe =
  process.env.NODE_ENV === "test" &&
  ["127.0.0.1", "localhost"].includes(url.hostname) &&
  /(?:^|[_-])test(?:[_-]|$)/i.test(url.pathname.slice(1)) &&
  !process.env.REDIS_URL;
const dbTest = safe ? test : test.skip;
let server: TestServer;
let tables: { id: string; name: string }[] = [];
let menuId: string;
let categoryId: string;
const keys: string[] = [];
const takeawayOrderIds: string[] = [];
let initialKey: string;
let initialOrderId: string;

before(async () => {
  if (!safe) return;
  const suffix = randomUUID();
  for (const number of [5, 6])
    tables.push(
      await prisma.table.create({
        data: { name: `Investigation Table${number} ${suffix}`, availabilityMode: "MANUAL_OPEN" },
      }),
    );
  const category = await prisma.category.create({
    data: { nameEn: `Table association ${suffix}`, nameMy: "Test", nameTh: "Test" },
  });
  categoryId = category.id;
  const menu = await prisma.menuItem.create({
    data: {
      categoryId,
      nameEn: "Simulated tea",
      nameMy: "Test",
      nameTh: "Test",
      price: 10,
      isAvailable: true,
      isActive: true,
    },
  });
  menuId = menu.id;
  server = await startTestServer();
});
after(async () => {
  if (!safe) return;
  // Resolve only this run's new table UUIDs, including rows from partial failures.
  const orders = await prisma.order.findMany({
    where: { OR: [{ tableId: { in: tables.map((table) => table.id) } }, { id: { in: takeawayOrderIds } }] },
    select: { id: true },
  });
  const ids = orders.map((order) => order.id);
  await prisma.orderIdempotencyKey.deleteMany({ where: { key: { in: keys } } });
  await prisma.printJob.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.order.deleteMany({ where: { id: { in: ids } } });
  await prisma.table.deleteMany({ where: { id: { in: tables.map((table) => table.id) } } });
  if (menuId) await prisma.menuItem.delete({ where: { id: menuId } });
  if (categoryId) await prisma.category.delete({ where: { id: categoryId } });
  if (server) await server.close();
  await prisma.$disconnect();
});
const key = () => {
  const value = randomUUID();
  keys.push(value);
  return value;
};
const body = (tableId: string, tableNumber?: string) => ({
  orderType: "DINE_IN",
  tableId,
  tableNumber,
  items: [{ menuItemId: menuId, quantity: 1 }],
});
const submit = async (payload: unknown, intent: string, referer?: string) => {
  const response = await fetch(`${server.baseUrl}/api/v1/orders`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": intent,
      ...(referer ? { Referer: referer } : {}),
    },
    body: JSON.stringify(payload),
  });
  return { status: response.status, body: (await response.json()) as any };
};

dbTest(
  "table UUID is authoritative: wrong valid Table6 UUID with Table5 label/referrer is accepted and originally printed as Table6",
  async () => {
    initialKey = key();
    const response = await submit(
      body(tables[1]!.id, tables[0]!.name),
      initialKey,
      `https://customer.test/waiter?tableId=${tables[0]!.id}`,
    );
    assert.equal(response.status, 201, JSON.stringify(response.body));
    initialOrderId = response.body.data.id;
    assert.equal(response.body.data.tableId, tables[1]!.id);
    assert.equal(response.body.data.tableNumber, tables[1]!.name);
    const jobs = await prisma.printJob.findMany({ where: { orderId: initialOrderId } });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]!.printType, "KITCHEN");
    assert.equal(jobs[0]!.status, "QUEUED");
    const payload = jobs[0]!.payload as any;
    assert.equal(payload.tableId, tables[1]!.id);
    assert.equal(payload.tableNumber, tables[1]!.name);
    assert.equal(payload.isReprint, undefined);
  },
);

dbTest(
  "switching Table6 to Table5 cannot reuse a previous order under the same idempotency key; a fresh intent uses Table5",
  async () => {
    const conflict = await submit(body(tables[0]!.id, tables[0]!.name), initialKey);
    assert.equal(conflict.status, 409, JSON.stringify(conflict.body));
    assert.equal(conflict.body.code, "IDEMPOTENCY_PAYLOAD_MISMATCH");
    const prior = await prisma.order.findUniqueOrThrow({ where: { id: initialOrderId } });
    assert.equal(prior.tableId, tables[1]!.id);
    assert.equal(await prisma.printJob.count({ where: { orderId: prior.id } }), 1);
    const next = await submit(body(tables[0]!.id), key());
    assert.equal(next.status, 201, JSON.stringify(next.body));
    assert.equal(next.body.data.tableId, tables[0]!.id);
    assert.equal(next.body.data.tableNumber, tables[0]!.name);
  },
);

dbTest(
  "four simultaneous customers at Table5 retain four independent orders and original tickets, including concurrent retries",
  async () => {
    const intents = Array.from({ length: 4 }, key);
    const payload = body(tables[0]!.id);
    const responses = await Promise.all(intents.map((intent) => submit(payload, intent)));
    assert(
      responses.every((result) => result.status === 201),
      JSON.stringify(responses),
    );
    const orders = responses.map((result) => result.body.data);
    assert.equal(new Set(orders.map((order) => order.id)).size, 4);
    assert.equal(new Set(orders.map((order) => order.orderNumber)).size, 4);
    assert(
      orders.every(
        (order) => order.tableId === tables[0]!.id && order.tableNumber === tables[0]!.name,
      ),
    );
    const retries = await Promise.all(intents.map((intent) => submit(payload, intent)));
    assert(
      retries.every((result) => result.status === 200),
      JSON.stringify(retries),
    );
    assert.deepEqual(
      retries.map((result) => result.body.data.id),
      orders.map((order) => order.id),
    );
    const jobs = await prisma.printJob.findMany({
      where: { orderId: { in: orders.map((order) => order.id) } },
    });
    assert.equal(jobs.length, 4);
    for (const job of jobs) {
      assert.equal(job.printType, "KITCHEN");
      assert.equal(job.status, "QUEUED");
      const ticket = job.payload as any;
      assert.equal(ticket.id, job.orderId);
      assert.equal(ticket.tableId, tables[0]!.id);
      assert.equal(ticket.tableNumber, tables[0]!.name);
      assert.equal(ticket.items.length, 1);
      assert.equal(ticket.items[0].orderId, job.orderId);
    }
  },
);

// Direct service calls below exercise real transactions without exhausting the
// unchanged customer-route per-IP rate limit in the four-customer HTTP tests.
dbTest(
  "lost-response retries return the accepted order after stock, table, payment and ticket state change",
  async () => {
    const intent = key();
    const request = body(tables[1]!.id);
    await prisma.menuItem.update({
      where: { id: menuId },
      data: { hasStockTracking: true, stock: 1 },
    });
    try {
      const first = await createOrder(request, { idempotencyKey: intent });
      const job = await prisma.printJob.findFirstOrThrow({ where: { orderId: first.order.id } });
      await prisma.printJob.update({
        where: { id: job.id },
        data: { status: "PRINTED", attemptCount: 1 },
      });
      await prisma.order.update({
        where: { id: first.order.id },
        data: { paymentStatus: "PAID", paidAt: new Date() },
      });
      await prisma.menuItem.update({
        where: { id: menuId },
        data: { isAvailable: false, price: 99 },
      });
      await prisma.table.update({
        where: { id: tables[1]!.id },
        data: { availabilityMode: "MANUAL_CLOSED" },
      });
      const retry = await createOrder(request, { idempotencyKey: intent });
      assert.equal(retry.created, false);
      assert.equal(retry.order.id, first.order.id);
      assert.equal(retry.order.paymentStatus, "PAID");
      assert.equal(retry.order.tableId, tables[1]!.id);
      const retained = await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
      assert.equal(retained.status, "PRINTED");
      assert.equal(retained.attemptCount, 1);
      assert.deepEqual(retained.payload, job.payload);
      assert.equal(await prisma.printJob.count({ where: { orderId: first.order.id } }), 1);
      await assert.rejects(
        createOrder({ ...request, tableId: tables[0]!.id }, { idempotencyKey: intent }),
        (error: any) => error.code === "IDEMPOTENCY_PAYLOAD_MISMATCH",
      );
    } finally {
      await prisma.table.update({
        where: { id: tables[1]!.id },
        data: { availabilityMode: "MANUAL_OPEN" },
      });
      await prisma.menuItem.update({
        where: { id: menuId },
        data: { isAvailable: true, price: 10, hasStockTracking: false, stock: null },
      });
    }
  },
);

dbTest(
  "concurrent retries of one customer intent consume the last stock once and create one original job",
  async () => {
    const intent = key();
    const request = body(tables[0]!.id);
    await prisma.menuItem.update({
      where: { id: menuId },
      data: { hasStockTracking: true, stock: 1 },
    });
    try {
      const responses = await Promise.all(
        Array.from({ length: 8 }, () => createOrder(request, { idempotencyKey: intent })),
      );
      assert.equal(responses.filter((response) => response.created).length, 1);
      assert.equal(new Set(responses.map((response) => response.order.id)).size, 1);
      assert.equal((await prisma.menuItem.findUniqueOrThrow({ where: { id: menuId } })).stock, 0);
      assert.equal(await prisma.printJob.count({ where: { orderId: responses[0]!.order.id } }), 1);
    } finally {
      await prisma.menuItem.update({
        where: { id: menuId },
        data: { hasStockTracking: false, stock: null, isAvailable: true },
      });
    }
  },
);

dbTest(
  "existing legacy idempotency hashes remain replayable without rewriting their records",
  async () => {
    const intent = key();
    const request = body(tables[0]!.id);
    // Reproduce the predecessor's enriched-request hash on this run's fake row.
    const canonical = (value: any): any =>
      Array.isArray(value)
        ? value.map(canonical)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((key) => [key, canonical(value[key])]),
            )
          : value;
    const validated = await validateCreateOrder(request);
    const legacyHash = createHash("sha256")
      .update(JSON.stringify(canonical(validated)))
      .digest("hex");
    const first = await createOrder(request, { idempotencyKey: intent });
    await prisma.orderIdempotencyKey.update({
      where: { key: intent },
      data: { requestHash: legacyHash },
    });
    const retry = await createOrder(request, { idempotencyKey: intent });
    assert.equal(retry.order.id, first.order.id);
    assert.equal(retry.created, false);
    assert.equal(
      (await prisma.orderIdempotencyKey.findUniqueOrThrow({ where: { key: intent } })).requestHash,
      legacyHash,
    );
    assert.equal(await prisma.printJob.count({ where: { orderId: first.order.id } }), 1);
  },
);

dbTest("closed table QR rejects dine-in and takeaway and does not create a print job", async (ctx) => {
  // The earlier scenarios intentionally use the same local HTTP server and IP.
  ctx.mock.timers.enable({ apis: ["Date"], now: Date.now() + 120_000 });
  const table = tables[0]!;
  await prisma.table.update({ where: { id: table.id }, data: { availabilityMode: "MANUAL_CLOSED" } });
  const intents = [key(), key()];
  const orderCount = await prisma.order.count();
  const jobCount = await prisma.printJob.count();
  try {
    for (const [index, orderType] of ["DINE_IN", "TAKEAWAY"].entries()) {
      const response = await submit({ ...body(table.id), orderType }, intents[index]!);
      assert.equal(response.status, 400);
      assert.match(response.body.message, /table is currently closed/);
    }
    assert.equal(await prisma.order.count(), orderCount);
    assert.equal(await prisma.printJob.count(), jobCount);
    assert.equal(await prisma.orderIdempotencyKey.count({ where: { key: { in: intents } } }), 0);
  } finally {
    await prisma.table.update({ where: { id: table.id }, data: { availabilityMode: "MANUAL_OPEN" } });
    ctx.mock.timers.reset();
  }
});

dbTest("public orders without a table stop after hours and manually opened QR and staff orders still work", async (ctx) => {
  const afterClosing = new Date();
  afterClosing.setUTCDate(afterClosing.getUTCDate() + 1);
  afterClosing.setUTCHours(15, 30, 0, 0); // 22:30 in Asia/Bangkok
  ctx.mock.timers.enable({ apis: ["Date"], now: afterClosing });
  const takeaway = {
    orderType: "TAKEAWAY",
    customerName: "Local test",
    items: [{ menuItemId: menuId, quantity: 1 }],
  };
  const intents = [key(), key()];
  try {
    for (const [index, payload] of [
      takeaway,
      { ...takeaway, orderType: "DELIVERY", deliveryAddress: "Local test" },
    ].entries()) {
      const response = await submit(payload, intents[index]!);
      assert.equal(response.status, 400);
      assert.equal(response.body.code, "SHOP_CLOSED");
    }
    const tableOrder = await submit({ ...takeaway, tableId: tables[0]!.id }, key());
    assert.equal(tableOrder.status, 201, JSON.stringify(tableOrder.body));
    takeawayOrderIds.push(tableOrder.body.data.id);
    assert.equal(tableOrder.body.data.tableId, null);
    // Node's mocked future date does not advance PostgreSQL's now(). Align this
    // fixture before the next daily-number allocation, keeping both clocks on
    // the simulated day without changing the application's numbering behavior.
    await prisma.order.update({ where: { id: tableOrder.body.data.id }, data: { createdAt: afterClosing } });
    const staff = await fetch(`${server.baseUrl}/api/v1/orders/manual`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${signToken({ sub: randomUUID(), role: "WAITER" })}`,
      },
      body: JSON.stringify(takeaway),
    });
    const staffOrder = await staff.json();
    assert.equal(staff.status, 201, JSON.stringify(staffOrder));
    takeawayOrderIds.push(staffOrder.data.id);
  } finally {
    ctx.mock.timers.reset();
  }
});
