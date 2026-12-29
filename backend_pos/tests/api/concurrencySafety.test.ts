import { env } from "../../src/config/env";
import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { startTestServer } from "../helpers/httpTestServer";
import {
  assertSafeTestDatabase,
  clearSecurityFixtures,
  createSecurityUser,
} from "../helpers/testDatabase";

const hasSafeTestDatabase =
  process.env.NODE_ENV === "test" && /test/i.test(process.env.DATABASE_URL ?? "");
const databaseTest = hasSafeTestDatabase ? test : test.skip;
const jsonHeaders = { "Content-Type": "application/json" };

const postJson = (url: string, body: unknown, token?: string, headers?: Record<string, string>) =>
  fetch(url, {
    method: "POST",
    headers: {
      ...jsonHeaders,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });

const patchJson = (url: string, body: unknown, token?: string) =>
  fetch(url, {
    method: "PATCH",
    headers: token ? { ...jsonHeaders, Authorization: `Bearer ${token}` } : jsonHeaders,
    body: JSON.stringify(body),
  });

const clearConcurrencyFixtures = async () => {
  assertSafeTestDatabase();
  await prisma.orderIdempotencyKey.deleteMany({
    where: { key: { startsWith: "concurrency-test-" } },
  });
  await prisma.printJob.deleteMany({
    where: {
      OR: [
        { printerId: { startsWith: "concurrency-test" } },
        { order: { tableNumber: "Concurrency Table" } },
        { order: { orderNumber: { startsWith: "CONCURRENCY-TEST-" } } },
      ],
    },
  });
  await prisma.orderItemModifier.deleteMany({
    where: { orderItem: { menuItem: { nameEn: { startsWith: "Concurrency Test" } } } },
  });
  await prisma.orderItemAddOn.deleteMany({
    where: { orderItem: { menuItem: { nameEn: { startsWith: "Concurrency Test" } } } },
  });
  await prisma.orderItem.deleteMany({
    where: { menuItem: { nameEn: { startsWith: "Concurrency Test" } } },
  });
  await prisma.order.deleteMany({
    where: {
      OR: [
        { orderNumber: { startsWith: "CONCURRENCY-TEST-" } },
        { tableNumber: "Concurrency Table" },
      ],
    },
  });
  await prisma.table.deleteMany({ where: { name: "Concurrency Table" } });
  await prisma.menuItem.deleteMany({
    where: { nameEn: { startsWith: "Concurrency Test" } },
  });
  await prisma.category.deleteMany({
    where: { nameEn: { startsWith: "Concurrency Test" } },
  });
  await clearSecurityFixtures();
};

const createAdminToken = async () => {
  const user = await createSecurityUser(
    "ADMIN",
    `admin-${Date.now()}-${Math.random().toString(36).slice(2)}@security.test`,
  );
  return signToken({ sub: user.id, role: "ADMIN" });
};

const createCategory = () =>
  prisma.category.create({
    data: {
      nameEn: `Concurrency Test Category ${Date.now()} ${Math.random()}`,
      nameMy: "Concurrency Test Category",
      nameTh: "Concurrency Test Category",
      orderIndex: 999,
    },
  });

const createStockedMenuItem = async (stock: number) => {
  const category = await createCategory();
  return prisma.menuItem.create({
    data: {
      categoryId: category.id,
      nameEn: `Concurrency Test Item ${Date.now()} ${Math.random()}`,
      nameMy: "Concurrency Test Item",
      nameTh: "Concurrency Test Item",
      price: 10,
      isAvailable: true,
      isActive: true,
      hasStockTracking: true,
      stock,
      initialStock: stock,
    },
  });
};

const createOrderRecord = async () =>
  prisma.order.create({
    data: {
      orderNumber: `CONCURRENCY-TEST-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      orderType: "DINE_IN",
      status: "OPEN",
      paymentStatus: "UNPAID",
      subtotal: 10,
      grandTotal: 10,
    },
  });

// Customer dine-in requests require a real active table, not just its label.
const createCustomerTable = () =>
  prisma.table.create({ data: { name: "Concurrency Table", availabilityMode: "MANUAL_OPEN" } });

databaseTest("two workers simultaneously claim one print job: one success only", async () => {
  assertSafeTestDatabase();
  await clearConcurrencyFixtures();
  const token = await createAdminToken();
  const order = await createOrderRecord();
  const job = await prisma.printJob.create({
    data: {
      orderId: order.id,
      printerId: "concurrency-test-kitchen",
      branchId: env.PRINT_BRANCH_ID,
      printType: "KITCHEN",
      payload: { orderId: order.id },
      status: "QUEUED",
      idempotencyKey: `concurrency-test-print-${order.id}`,
      queuedAt: new Date(),
    },
  });
  const server = await startTestServer();

  try {
    const [first, second] = await Promise.all([
      postJson(
        `${server.baseUrl}/api/v1/print-jobs/claim`,
        { printerId: "concurrency-test-kitchen", androidDeviceId: "device-a", limit: 1 },
        token,
      ),
      postJson(
        `${server.baseUrl}/api/v1/print-jobs/claim`,
        { printerId: "concurrency-test-kitchen", androidDeviceId: "device-b", limit: 1 },
        token,
      ),
    ]);
    const firstBody = await first.json();
    const secondBody = await second.json();
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal((firstBody.data.length ?? 0) + (secondBody.data.length ?? 0), 1);

    const claimed = await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.match(claimed.claimedBy ?? "", /^device-[ab]$/);
    assert.equal(claimed.status, "DISPATCHED");
  } finally {
    await server.close();
    await clearConcurrencyFixtures();
  }
});

databaseTest(
  "a second worker cannot acknowledge a valid lease owned by another worker",
  async () => {
    assertSafeTestDatabase();
    await clearConcurrencyFixtures();
    const token = await createAdminToken();
    const order = await createOrderRecord();
    const job = await prisma.printJob.create({
      data: {
        orderId: order.id,
        printerId: "concurrency-test-kitchen",
        branchId: env.PRINT_BRANCH_ID,
        printType: "KITCHEN",
        payload: { orderId: order.id },
        status: "DISPATCHED",
        idempotencyKey: `concurrency-test-print-${order.id}`,
        queuedAt: new Date(),
        dispatchedAt: new Date(),
        claimedBy: "device-a",
        claimedAt: new Date(),
        leaseExpiresAt: new Date(Date.now() + 120_000),
        androidDeviceId: "device-a",
      },
    });
    const server = await startTestServer();

    try {
      const poll = async (device: string) => {
        const result = await fetch(
          server.baseUrl +
            "/api/v1/print-jobs?printerId=concurrency-test-kitchen" +
            (device ? "&androidDeviceId=" + device : ""),
          {
            headers: { Authorization: "Bearer " + token },
          },
        );
        assert.equal(result.status, 200);
        return (await result.json()).data.map((j: { id: string }) => j.id);
      };
      assert.deepEqual(await poll("device-b"), []);
      assert.deepEqual(await poll(""), []);
      assert.deepEqual(await poll("device-a"), [job.id]);
      // The printer may have written paper already. Expiration alone must
      // never transfer a dispatched ticket to a different device.
      await prisma.printJob.update({
        where: { id: job.id },
        data: { leaseExpiresAt: new Date(0) },
      });
      assert.deepEqual(await poll("device-b"), []);
      assert.deepEqual(await poll("device-a"), [job.id]);
      await prisma.printJob.update({
        where: { id: job.id },
        data: { status: "RETRYING", leaseExpiresAt: new Date(Date.now() + 120000) },
      });
      assert.deepEqual(await poll("device-b"), []);
      assert.equal(
        (await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } })).claimedBy,
        "device-a",
      );
      assert.deepEqual(await poll("device-a"), [job.id]);
      const response = await patchJson(
        `${server.baseUrl}/api/v1/print-jobs/${job.id}/ack`,
        {
          printerId: "concurrency-test-kitchen",
          androidDeviceId: "device-b",
          status: "PRINTED",
        },
        token,
      );
      assert.equal(response.status, 409);
    } finally {
      await server.close();
      await clearConcurrencyFixtures();
    }
  },
);

databaseTest("an expired print-job lease can be reclaimed by another worker", async () => {
  assertSafeTestDatabase();
  await clearConcurrencyFixtures();
  const token = await createAdminToken();
  const order = await createOrderRecord();
  const job = await prisma.printJob.create({
    data: {
      orderId: order.id,
      printerId: "concurrency-test-kitchen",
      branchId: env.PRINT_BRANCH_ID,
      printType: "KITCHEN",
      payload: { orderId: order.id },
      status: "QUEUED",
      idempotencyKey: `concurrency-test-print-${order.id}`,
      queuedAt: new Date(),
      claimedBy: "device-a",
      claimedAt: new Date(Date.now() - 180_000),
      leaseExpiresAt: new Date(Date.now() - 60_000),
      androidDeviceId: "device-a",
    },
  });
  const server = await startTestServer();

  try {
    const response = await postJson(
      `${server.baseUrl}/api/v1/print-jobs/claim`,
      { printerId: "concurrency-test-kitchen", androidDeviceId: "device-b", limit: 1 },
      token,
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].id, job.id);
    const reclaimed = await prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.equal(reclaimed.claimedBy, "device-b");
  } finally {
    await server.close();
    await clearConcurrencyFixtures();
  }
});

databaseTest("duplicate order creation with one idempotency key creates one order and print job", async () => {
  assertSafeTestDatabase();
  await clearConcurrencyFixtures();
  const item = await createStockedMenuItem(2);
  const table = await createCustomerTable();
  const payload = {
    orderType: "DINE_IN",
    tableId: table.id,
    tableNumber: "Concurrency Table",
    items: [{ menuItemId: item.id, quantity: 1 }],
  };
  const key = `concurrency-test-order-${Date.now()}`;
  const server = await startTestServer();

  try {
    const [first, second] = await Promise.all([
      postJson(`${server.baseUrl}/api/v1/orders`, payload, undefined, {
        "Idempotency-Key": key,
      }),
      postJson(`${server.baseUrl}/api/v1/orders`, payload, undefined, {
        "Idempotency-Key": key,
      }),
    ]);
    const firstBody = await first.json();
    const secondBody = await second.json();
    assert.ok([200, 201].includes(first.status));
    assert.ok([200, 201].includes(second.status));
    assert.equal(firstBody.data.id, secondBody.data.id);

    const orders = await prisma.order.findMany({
      where: { items: { some: { menuItemId: item.id } } },
    });
    const printJobs = await prisma.printJob.findMany({ where: { orderId: firstBody.data.id } });
    const updatedItem = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(orders.length, 1);
    assert.equal(printJobs.length, 1);
    assert.equal(updatedItem.stock, 1);
  } finally {
    await server.close();
    await clearConcurrencyFixtures();
  }
});

databaseTest("same idempotency key with a different payload returns conflict", async () => {
  assertSafeTestDatabase();
  await clearConcurrencyFixtures();
  const item = await createStockedMenuItem(5);
  const table = await createCustomerTable();
  const key = `concurrency-test-order-conflict-${Date.now()}`;
  const server = await startTestServer();

  try {
    const first = await postJson(
      `${server.baseUrl}/api/v1/orders`,
      {
        orderType: "DINE_IN",
        tableId: table.id,
        tableNumber: "Concurrency Table",
        items: [{ menuItemId: item.id, quantity: 1 }],
      },
      undefined,
      { "Idempotency-Key": key },
    );
    assert.equal(first.status, 201);

    const second = await postJson(
      `${server.baseUrl}/api/v1/orders`,
      {
        orderType: "DINE_IN",
        tableId: table.id,
        tableNumber: "Concurrency Table",
        items: [{ menuItemId: item.id, quantity: 2 }],
      },
      undefined,
      { "Idempotency-Key": key },
    );
    assert.equal(second.status, 409);
  } finally {
    await server.close();
    await clearConcurrencyFixtures();
  }
});

databaseTest("concurrent stock deduction never produces negative stock", async () => {
  assertSafeTestDatabase();
  await clearConcurrencyFixtures();
  const item = await createStockedMenuItem(1);
  const table = await createCustomerTable();
  const payload = {
    orderType: "DINE_IN",
    tableId: table.id,
    tableNumber: "Concurrency Table",
    items: [{ menuItemId: item.id, quantity: 1 }],
  };
  const server = await startTestServer();

  try {
    const [first, second] = await Promise.all([
      postJson(`${server.baseUrl}/api/v1/orders`, payload, undefined, {
        "Idempotency-Key": `concurrency-test-stock-a-${Date.now()}`,
      }),
      postJson(`${server.baseUrl}/api/v1/orders`, payload, undefined, {
        "Idempotency-Key": `concurrency-test-stock-b-${Date.now()}`,
      }),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const updatedItem = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } });
    const orders = await prisma.order.findMany({
      where: { items: { some: { menuItemId: item.id } } },
    });
    assert.equal(updatedItem.stock, 0);
    assert.equal(orders.length, 1);
  } finally {
    await server.close();
    await clearConcurrencyFixtures();
  }
});
