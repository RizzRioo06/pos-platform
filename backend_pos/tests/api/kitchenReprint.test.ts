import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { prisma } from "../../src/config/prisma";
import { env } from "../../src/config/env";
import { signToken } from "../../src/utils/jwt";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";
import { addOrderItem } from "../../src/services/order.service";

// Unlike broad fixture cleanup, this suite touches only UUIDs it creates. Fail
// closed unless a disposable, localhost test database is explicitly configured.
const url = new URL(process.env.DATABASE_URL || "postgresql://invalid/invalid");
const safe =
  process.env.NODE_ENV === "test" &&
  ["127.0.0.1", "localhost"].includes(url.hostname) &&
  /(?:^|[_-])test(?:[_-]|$)/i.test(url.pathname.slice(1));
const dbTest = safe ? test : test.skip;
let server: TestServer;
const orderIds: string[] = [];
const tableIds: string[] = [];
const menuIds: string[] = [];
const categoryIds: string[] = [];
const customerKeys: string[] = [];
let sharedCustomerTable: string;
let customerOrders: any[] = [];
let customerMenuId: string;
const fixtureTime = new Date("2026-10-18T05:00:00Z").getTime();
const requester = randomUUID();
const anotherRequester = randomUUID();
const token = () => signToken({ sub: requester, role: "WAITER" });
before(async () => {
  if (safe) {
    if (process.env.REPRINT_TEST_COMPILED === "1") {
      // Built application in production mode, still using only the explicitly
      // whitelisted disposable local database and loopback HTTP listener.
      const previous = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = "production";
        server = await startTestServer("../../dist/src/app");
      } finally {
        process.env.NODE_ENV = previous;
      }
    } else server = await startTestServer();
  }
});
after(async () => {
  if (!safe) return;
  await prisma.orderIdempotencyKey.deleteMany({ where: { key: { in: customerKeys } } });
  await prisma.printJob.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.table.deleteMany({ where: { id: { in: tableIds } } });
  await prisma.menuItem.deleteMany({ where: { id: { in: menuIds } } });
  await prisma.category.deleteMany({ where: { id: { in: categoryIds } } });
  await server.close();
  await prisma.$disconnect();
});
const post = async (path: string, body: unknown, auth = token()) => {
  const response = await fetch(`${server.baseUrl}/api/v1/print-jobs${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
};
const table = async () => {
  const row = await prisma.table.create({ data: { name: `Reprint Test ${randomUUID()}` } });
  tableIds.push(row.id);
  return row;
};
const order = async (tableId: string, count = 1, overrides: any = {}) => {
  const row = await prisma.order.create({
    data: {
      orderNumber: `REPRINT-TEST-${randomUUID()}`,
      orderType: "DINE_IN",
      tableId,
      tableNumber: tableId,
      createdAt: new Date(fixtureTime + orderIds.length * 1000),
      subtotal: count,
      grandTotal: count,
      items: {
        create: Array.from({ length: count }, (_, i) => ({
          manualName: `Simulated kitchen item ${i}`,
          manualPrintToKitchen: true,
          quantity: 1,
          unitPrice: 1,
          lineTotal: 1,
        })),
      },
      ...overrides,
    },
    include: { items: true },
  });
  orderIds.push(row.id);
  return row;
};
const review = async (ids: string[]) => {
  const response = await post("/kitchen-reprints/preview", { orderIds: ids });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.data;
};
const intent = (preview: any, extra: any = {}) => ({
  intentId: randomUUID(),
  previewToken: preview.previewToken,
  reason: "Verified paper was damaged",
  deviceId: "simulated-terminal-a",
  confirmed: true,
  sameSeatingConfirmed: true,
  paperSize: "80mm",
  kitchenLanguage: "EN",
  ...extra,
});

const appRequest = async (
  path: string,
  body?: unknown,
  key?: string,
  method = "POST",
  authenticated = false,
) => {
  const response = await fetch(`${server.baseUrl}/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(authenticated ? { Authorization: `Bearer ${token()}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as any };
};

dbTest(
  "four independent customers at one table can concurrently submit identical orders and retry independently",
  async () => {
    const sourceTable = await prisma.table.create({
      data: { name: `Four Customer Test ${randomUUID()}`, availabilityMode: "MANUAL_OPEN" },
    });
    tableIds.push(sourceTable.id);
    sharedCustomerTable = sourceTable.id;
    const category = await prisma.category.create({
      data: { nameEn: "Customer concurrency", nameMy: "Test", nameTh: "Test" },
    });
    categoryIds.push(category.id);
    const menu = await prisma.menuItem.create({
      data: {
        categoryId: category.id,
        nameEn: "Simulated tea",
        nameMy: "Test",
        nameTh: "Test",
        price: 10,
        isActive: true,
        isAvailable: true,
      },
    });
    menuIds.push(menu.id);
    customerMenuId = menu.id;
    const keys = Array.from({ length: 4 }, () => randomUUID());
    customerKeys.push(...keys);
    const payload = {
      orderType: "DINE_IN",
      tableId: sourceTable.id,
      items: [{ menuItemId: menu.id, quantity: 1 }],
    };
    const responses = await Promise.all(keys.map((key) => appRequest("/orders", payload, key)));
    // Track committed rows even when an assertion exposes an ordering bug.
    customerOrders = await prisma.order.findMany({ where: { tableId: sourceTable.id } });
    orderIds.push(...customerOrders.map((order) => order.id));
    assert(
      responses.every((response) => response.status === 201),
      JSON.stringify(
        responses.map((response) => ({ status: response.status, body: response.body })),
      ),
    );
    assert.equal(new Set(responses.map((response) => response.body.data.id)).size, 4);
    assert.equal(new Set(responses.map((response) => response.body.data.orderNumber)).size, 4);
    const jobs = await prisma.printJob.findMany({
      where: { orderId: { in: customerOrders.map((order) => order.id) } },
    });
    assert.equal(jobs.length, 4);
    for (const job of jobs) {
      const ticket = job.payload as any;
      assert.equal(job.printType, "KITCHEN");
      assert.equal(job.status, "QUEUED");
      assert.equal(ticket.items.length, 1);
      assert.equal(ticket.items[0].orderId, job.orderId);
      assert.equal(ticket.tableId, sourceTable.id);
      assert.equal(ticket.isReprint, undefined);
      assert.equal(
        job.idempotencyKey,
        `order:${job.orderId}:printer:${job.printerId}:type:KITCHEN:version:1`,
      );
    }
    const retries = await Promise.all(keys.map((key) => appRequest("/orders", payload, key)));
    assert(
      retries.every((response) => response.status === 200),
      JSON.stringify(retries),
    );
    assert.deepEqual(
      retries.map((response) => response.body.data.id),
      responses.map((response) => response.body.data.id),
    );
    assert.equal(
      await prisma.printJob.count({
        where: { orderId: { in: customerOrders.map((order) => order.id) } },
      }),
      4,
    );
    const active = await appRequest(
      `/orders/public/active?tableId=${sourceTable.id}`,
      undefined,
      undefined,
      "GET",
    );
    assert.equal(active.status, 200);
    assert.equal(active.body.data.length, 4);
  },
);

dbTest(
  "additional customer orders, added-item kitchen tickets, grouped payment, and table reuse preserve their existing contracts",
  async () => {
    assert.equal(customerOrders.length, 4, "Concurrent customer setup must have succeeded");
    const key = randomUUID();
    customerKeys.push(key);
    const extra = await appRequest(
      "/orders",
      {
        orderType: "DINE_IN",
        tableId: sharedCustomerTable,
        items: [{ menuItemId: customerMenuId, quantity: 1 }],
      },
      key,
    );
    if (extra.status === 201) {
      customerOrders.push(extra.body.data);
      orderIds.push(extra.body.data.id);
    }
    assert.equal(extra.status, 201, JSON.stringify(extra));
    assert.equal(customerOrders.length, 5);
    const original = customerOrders[0]!;
    const originalJob = await prisma.printJob.findFirstOrThrow({ where: { orderId: original.id } });
    const added = await appRequest(
      `/orders/${original.id}/items`,
      { type: "MENU_ITEM", menuItemId: customerMenuId, quantity: 2 },
      undefined,
      "POST",
      true,
    );
    assert.equal(added.status, 201, JSON.stringify(added));
    assert.equal(added.body.data.items.length, 2);
    assert.equal(Number(added.body.data.grandTotal), 30);
    const kitchenJobs = await prisma.printJob.findMany({ where: { orderId: original.id } });
    assert.equal(kitchenJobs.length, 2);
    const supplement = kitchenJobs.find((job) => job.id !== originalJob.id)!;
    assert(supplement.idempotencyKey.includes(":item:"));
    assert.equal((supplement.payload as any).items.length, 1);
    assert.equal((supplement.payload as any).items[0].quantity, 2);
    assert.equal((supplement.payload as any).isReprint, undefined);
    assert.deepEqual(
      (await prisma.printJob.findUniqueOrThrow({ where: { id: originalJob.id } })).payload,
      originalJob.payload,
    );
    const beforePayment = await prisma.printJob.count({
      where: { orderId: { in: customerOrders.map((order) => order.id) } },
    });
    const paid = await appRequest(
      "/payments/confirm",
      {
        orderIds: customerOrders.map((order) => order.id),
        paymentMethod: "CASH",
        receivedAmount: 70,
      },
      undefined,
      "PATCH",
      true,
    );
    assert.equal(paid.status, 200, JSON.stringify(paid));
    assert.equal(paid.body.data.totalAmount, 70);
    assert.equal(paid.body.data.changeAmount, 0);
    assert.equal(paid.body.data.orders.length, 5);
    assert(paid.body.data.orders.every((order: any) => order.paymentStatus === "PAID"));
    let active = await appRequest(
      `/orders/public/active?tableId=${sharedCustomerTable}`,
      undefined,
      undefined,
      "GET",
    );
    assert.equal(active.body.data.length, 0);
    assert.equal(
      await prisma.printJob.count({
        where: { orderId: { in: customerOrders.map((order) => order.id) } },
      }),
      beforePayment,
    );
    const receipt = await post("", {
      orderId: original.id,
      printType: "RECEIPT",
      payload: { orders: [added.body.data], paymentMethod: "CASH" },
      idempotencyKey: `customer-receipt:${original.id}`,
    });
    assert.equal(receipt.status, 201);
    assert.equal(receipt.body.data.printType, "RECEIPT");
    const nextKey = randomUUID();
    customerKeys.push(nextKey);
    const next = await appRequest(
      "/orders",
      {
        orderType: "DINE_IN",
        tableId: sharedCustomerTable,
        items: [{ menuItemId: customerMenuId, quantity: 1 }],
      },
      nextKey,
    );
    if (next.status === 201) orderIds.push(next.body.data.id);
    assert.equal(next.status, 201, JSON.stringify(next));
    active = await appRequest(
      `/orders/public/active?tableId=${sharedCustomerTable}`,
      undefined,
      undefined,
      "GET",
    );
    assert.deepEqual(
      active.body.data.map((order: any) => order.id),
      [next.body.data.id],
    );
    assert.equal(
      await prisma.order.count({
        where: { id: { in: customerOrders.map((order) => order.id) }, paymentStatus: "PAID" },
      }),
      5,
    );
    assert.equal(
      await prisma.printJob.count({ where: { orderId: next.body.data.id, printType: "KITCHEN" } }),
      1,
    );
  },
);

dbTest(
  "concurrent requests from multiple terminals for one intent create one job with audit provenance",
  async () => {
    const source = await order((await table()).id);
    const request = intent(await review([source.id]));
    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        post("/kitchen-reprints", { ...request, deviceId: `terminal-${i}` }),
      ),
    );
    assert(
      responses.every((response) => response.status === 200),
      JSON.stringify(responses),
    );
    assert.equal(new Set(responses.map((response) => response.body.data.id)).size, 1);
    assert.equal(
      await prisma.printJob.count({
        where: { idempotencyKey: `kitchen-reprint:v1:${request.intentId}` },
      }),
      1,
    );
    const payload = responses[0]!.body.data.payload;
    assert.equal(payload.kitchenReprintAudit.requesterId, requester);
    assert.equal(payload.kitchenReprintAudit.tableId, source.tableId);
    assert.deepEqual(payload.sourceOrderIds, [source.id]);
    assert.equal(payload.items[0].orderId, source.id);
  },
);

dbTest(
  "lost response retries resolve the existing job after order state changes; new deliberate intents still work",
  async () => {
    const source = await order((await table()).id);
    const preview = await review([source.id]);
    const request = intent(preview);
    const first = await post("/kitchen-reprints", request); // simulate discarding the response
    await prisma.order.update({
      where: { id: source.id },
      data: { paymentStatus: "PAID", paidAt: new Date() },
    });
    await prisma.printJob.update({
      where: { id: first.body.data.id },
      data: { status: "PRINTED", attemptCount: 1, completedAt: new Date() },
    });
    const retry = await post("/kitchen-reprints", request);
    assert.equal(first.status, 200);
    assert.equal(retry.status, 200);
    assert.equal(first.body.data.id, retry.body.data.id);
    assert.equal(retry.body.data.status, "PRINTED");
    assert.equal(retry.body.data.attemptCount, 1);
    const next = await post("/kitchen-reprints", intent(await review([source.id])));
    assert.equal(next.status, 200);
    assert.notEqual(next.body.data.id, first.body.data.id);
  },
);

dbTest("intent hash rejects changed reasons and isolates requesters", async () => {
  const source = await order((await table()).id);
  const request = intent(await review([source.id]));
  assert.equal((await post("/kitchen-reprints", request)).status, 200);
  assert.equal(
    (await post("/kitchen-reprints", { ...request, reason: "Different reason for same key" }))
      .status,
    409,
  );
  assert.equal(
    (await post("/kitchen-reprints", request, signToken({ sub: anotherRequester, role: "WAITER" })))
      .status,
    409,
  );
  const response = await fetch(
    `${server.baseUrl}/api/v1/print-jobs/kitchen-reprints/${request.intentId}`,
    {
      headers: { Authorization: `Bearer ${signToken({ sub: anotherRequester, role: "WAITER" })}` },
    },
  );
  assert.equal(response.status, 403);
});

dbTest(
  "explicit session review prints exactly selected items, never unrelated table orders",
  async () => {
    const tableId = (await table()).id;
    const earlier = await order(tableId, 5, { createdAt: new Date(fixtureTime - 60000) });
    const latest = await order(tableId);
    const other = await order((await table()).id);
    const preview = await review([earlier.id, latest.id]);
    assert.equal(preview.orders.flatMap((o: any) => o.items).length, 6);
    assert.equal(
      (await post("/kitchen-reprints", intent(preview, { sameSeatingConfirmed: false }))).status,
      409,
    );
    const accepted = await post("/kitchen-reprints", intent(preview));
    assert.equal(accepted.status, 200);
    assert.deepEqual(
      new Set(accepted.body.data.payload.items.map((i: any) => i.orderId)),
      new Set([earlier.id, latest.id]),
    );
    assert.equal(
      (await post("/kitchen-reprints/preview", { orderIds: [latest.id, other.id] })).status,
      409,
    );
    assert.equal(
      (await post("/kitchen-reprints/preview", { orderIds: [latest.id, latest.id] })).status,
      400,
    );
  },
);

dbTest(
  "reused tables reject cross-day and known settlement boundaries; single old-order reprints remain possible",
  async () => {
    const tableId = (await table()).id;
    const old = await order(tableId, 1, { createdAt: new Date(fixtureTime - 86400000) });
    const current = await order(tableId);
    assert.equal(
      (await post("/kitchen-reprints/preview", { orderIds: [old.id, current.id] })).status,
      409,
    );
    assert.equal((await post("/kitchen-reprints", intent(await review([old.id])))).status, 200);
    const morning = await order(tableId, 1, { createdAt: new Date(fixtureTime - 180000) });
    await order(tableId, 1, { paymentStatus: "PAID", paidAt: new Date(fixtureTime - 60000) });
    assert.equal(
      (await post("/kitchen-reprints/preview", { orderIds: [morning.id, current.id] })).status,
      409,
    );
  },
);

dbTest(
  "identical settlement timestamps cannot merge different payments or unverified legacy orders",
  async () => {
    const tableId = (await table()).id;
    const paid = { paymentStatus: "PAID", paidAt: new Date(fixtureTime) };
    const first = await order(tableId, 1, { ...paid, paymentId: randomUUID() });
    const second = await order(tableId, 1, { ...paid, paymentId: randomUUID() });
    const ids = [first.id, second.id];
    const preview = () => post("/kitchen-reprints/preview", { orderIds: ids });
    assert.equal((await preview()).status, 409);
    await prisma.order.updateMany({ where: { id: { in: ids } }, data: { paymentId: null } });
    assert.equal((await preview()).status, 409);
    assert.equal((await post("/kitchen-reprints/preview", { orderIds: [first.id] })).status, 200);
    await prisma.order.updateMany({
      where: { id: { in: ids } },
      data: { paymentId: randomUUID() },
    });
    assert.equal((await preview()).status, 200);
  },
);

dbTest("stale or tampered previews and missing confirmation never create jobs", async () => {
  const source = await order((await table()).id);
  const preview = await review([source.id]);
  assert.equal(
    (await post("/kitchen-reprints/preview", { orderIds: [source.id] }, preview.previewToken))
      .status,
    401,
  );
  assert.equal(
    (await post("/kitchen-reprints", intent(preview, { confirmed: false }))).status,
    400,
  );
  assert.equal(
    (
      await post(
        "/kitchen-reprints",
        intent(preview, { previewToken: `${preview.previewToken}tampered` }),
      )
    ).status,
    409,
  );
  await prisma.orderItem.update({ where: { id: source.items[0]!.id }, data: { quantity: 2 } });
  assert.equal((await post("/kitchen-reprints", intent(preview))).status, 409);
  assert.equal(await prisma.printJob.count({ where: { orderId: source.id } }), 0);
});

dbTest(
  "old generic kitchen requests fail closed; receipts and legitimate added-item printing remain intact",
  async () => {
    const source = await order((await table()).id);
    const legacy = await post("", {
      orderId: source.id,
      printType: "KITCHEN",
      payload: { isReprint: true },
    });
    assert.equal(legacy.status, 409);
    assert.equal(legacy.body.code, "REPRINT_CONFIRMATION_REQUIRED");
    assert.equal(
      (await post("", { orderId: source.id, printType: "RECEIPT", payload: { orders: [source] } }))
        .status,
      201,
    );
    const updated = await addOrderItem(source.id, {
      type: "CUSTOM",
      name: "New simulated kitchen item",
      quantity: 1,
      unitPrice: 1,
      printToKitchen: true,
    });
    const jobs = await prisma.printJob.findMany({
      where: { orderId: source.id, printType: "KITCHEN" },
    });
    assert.equal(jobs.length, 1);
    const payload = jobs[0]!.payload as any;
    assert.equal(payload.items.length, 1);
    assert.equal(payload.items[0].manualName, "New simulated kitchen item");
    assert.equal(payload.isReprint, undefined);
    assert(jobs[0]!.idempotencyKey.includes(":item:"));
    assert.equal(updated.items.length, 2);
  },
);

dbTest(
  "closing an unaccepted intent blocks late requests without cancelling an accepted print",
  async () => {
    const source = await order((await table()).id);
    const request = intent(await review([source.id]));
    const closed = await post("/kitchen-reprints/close-unaccepted", request);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.data.status, "CANCELLED");
    const late = await post("/kitchen-reprints", request);
    assert.equal(late.status, 200);
    assert.equal(late.body.data.id, closed.body.data.id);
    assert.equal(late.body.data.status, "CANCELLED");
    const acceptedRequest = intent(await review([source.id]));
    const accepted = await post("/kitchen-reprints", acceptedRequest);
    const resolved = await post("/kitchen-reprints/close-unaccepted", acceptedRequest);
    assert.equal(resolved.body.data.id, accepted.body.data.id);
    assert.equal(resolved.body.data.status, "QUEUED");
  },
);

dbTest("create-versus-close races leave exactly one immutable result per intent", async () => {
  const source = await order((await table()).id);
  const request = intent(await review([source.id]));
  const results = await Promise.all([
    post("/kitchen-reprints", request),
    post("/kitchen-reprints/close-unaccepted", request),
  ]);
  assert(
    results.every((result) => result.status === 200),
    JSON.stringify(results),
  );
  assert.equal(results[0].body.data.id, results[1].body.data.id);
  assert.equal(results[0].body.data.status, results[1].body.data.status);
  assert.equal(
    await prisma.printJob.count({
      where: { idempotencyKey: `kitchen-reprint:v1:${request.intentId}` },
    }),
    1,
  );
});

dbTest(
  "simulated consumer prints each accepted job once, skips closed intents, and ACK retries create no jobs",
  async () => {
    const countBefore = await prisma.printJob.count({ where: { orderId: { in: orderIds } } });
    const expected = await prisma.printJob.count({
      where: { orderId: { in: orderIds }, status: "QUEUED" },
    });
    const printed = new Set<string>();
    while (true) {
      const claimed = await post("/claim", {
        androidDeviceId: "simulated-printer",
        printerId: env.KITCHEN_PRINTER_ID,
        limit: 10,
      });
      assert.equal(claimed.status, 200);
      if (!claimed.body.data.length) break;
      for (const job of claimed.body.data) {
        assert(orderIds.includes(job.orderId));
        assert(!printed.has(job.id));
        printed.add(job.id); // fake physical output: no transport or printer is used
        for (const status of ["RECEIVED", "PRINTING", "PRINTED", "PRINTED"]) {
          const response = await fetch(`${server.baseUrl}/api/v1/print-jobs/${job.id}/ack`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
            body: JSON.stringify({
              printerId: job.printerId,
              androidDeviceId: "simulated-printer",
              status,
            }),
          });
          assert.equal(response.status, 200, await response.text());
        }
      }
    }
    assert.equal(printed.size, expected);
    assert.equal(
      await prisma.printJob.count({ where: { orderId: { in: orderIds } } }),
      countBefore,
    );
    assert.equal(
      await prisma.printJob.count({
        where: { orderId: { in: orderIds }, status: "CANCELLED", id: { in: [...printed] } },
      }),
      0,
    );
  },
);
