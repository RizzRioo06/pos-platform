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
const tablePrefix = "Atomic Payment Table";
const orderPrefix = "ATOMIC-PAYMENT-";

const clearFixtures = async () => {
  assertSafeTestDatabase();
  await prisma.order.deleteMany({
    where: {
      OR: [
        { orderNumber: { startsWith: orderPrefix } },
        { table: { name: { startsWith: tablePrefix } } },
      ],
    },
  });
  await prisma.table.deleteMany({ where: { name: { startsWith: tablePrefix } } });
  await clearSecurityFixtures();
};

const createToken = async () => {
  const user = await createSecurityUser(
    "ADMIN",
    `atomic-payment-${Date.now()}-${Math.random().toString(36).slice(2)}@security.test`,
  );
  return signToken({ sub: user.id, role: "ADMIN" });
};

const createTableOrders = async (totals: number[]) => {
  const table = await prisma.table.create({
    data: { name: `${tablePrefix} ${Date.now()} ${Math.random()}` },
  });
  const orders = [];
  for (const [index, total] of totals.entries()) {
    orders.push(
      await prisma.order.create({
        data: {
          orderNumber: `${orderPrefix}${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
          orderType: "DINE_IN",
          status: "OPEN",
          paymentStatus: "UNPAID",
          tableId: table.id,
          tableNumber: table.name,
          subtotal: total,
          grandTotal: total,
        },
      }),
    );
  }
  return { table, orders };
};

const confirm = (baseUrl: string, token: string, body: unknown) =>
  fetch(`${baseUrl}/api/v1/payments/confirm`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

databaseTest("one cash request pays the complete table group atomically", async () => {
  await clearFixtures();
  const token = await createToken();
  const { orders } = await createTableOrders([40, 45]);
  const server = await startTestServer();

  try {
    const response = await confirm(server.baseUrl, token, {
      orderIds: orders.map((order) => order.id),
      paymentMethod: "CASH",
      receivedAmount: 100,
      paymentNote: "  counter payment  ",
    });
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.data.totalAmount, 85);
    assert.equal(body.data.receivedAmount, 100);
    assert.equal(body.data.changeAmount, 15);
    assert.equal(body.data.paymentNote, "counter payment");
    assert.equal(body.data.orders.length, 2);

    const updated = await prisma.order.findMany({
      where: { id: { in: orders.map((order) => order.id) } },
      orderBy: { id: "asc" },
    });
    assert(updated.every((order) => order.paymentStatus === "PAID"));
    assert(updated.every((order) => order.paymentMethod === "CASH"));
    assert.equal(
      updated.reduce((sum, order) => sum + Number(order.receivedAmount), 0),
      100,
    );
    assert.equal(
      updated.reduce((sum, order) => sum + Number(order.changeAmount), 0),
      15,
    );
    assert.equal(updated.filter((order) => Number(order.changeAmount) > 0).length, 1);
    assert.equal(new Set(updated.map((order) => order.paidAt?.toISOString())).size, 1);
  } finally {
    await server.close();
    await clearFixtures();
  }
});

databaseTest("a stale partial-table snapshot is rejected without paying any order", async () => {
  await clearFixtures();
  const token = await createToken();
  const { orders } = await createTableOrders([40, 45]);
  const server = await startTestServer();

  try {
    const response = await confirm(server.baseUrl, token, {
      orderIds: [orders[0]!.id],
      paymentMethod: "PROMPTPAY",
    });
    const body = await response.json();
    assert.equal(response.status, 409, JSON.stringify(body));
    assert.equal(body.code, "PAYMENT_GROUP_CHANGED");
    assert.deepEqual(new Set(body.orderIds), new Set(orders.map((order) => order.id)));
    assert.equal(body.totalAmount, 85);
    assert.equal(
      await prisma.order.count({
        where: { id: { in: orders.map((order) => order.id) }, paymentStatus: "PAID" },
      }),
      0,
    );
  } finally {
    await server.close();
    await clearFixtures();
  }
});

databaseTest("payment review refreshes every open unpaid order and rejects a changed total", async () => {
  await clearFixtures();
  const token = await createToken();
  const { table, orders } = await createTableOrders([40, 45, 99]);
  const [oldOrder, currentOrder, closedOrder] = orders;
  await prisma.order.update({
    where: { id: oldOrder!.id },
    data: { createdAt: new Date("2020-01-01T00:00:00Z") },
  });
  await prisma.order.update({ where: { id: closedOrder!.id }, data: { status: "COMPLETED" } });
  const server = await startTestServer();
  const reviewUrl = `${server.baseUrl}/api/v1/payments/${currentOrder!.id}/review`;
  const review = async () => {
    const response = await fetch(reviewUrl, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return (await response.json()).data;
  };
  try {
    assert.equal((await fetch(reviewUrl)).status, 401);
    const initial = await review();
    assert.deepEqual(initial.orders.map((order: { id: string }) => order.id), [oldOrder!.id, currentOrder!.id]);
    assert.equal(initial.totalAmount, 85);

    const extra = await prisma.order.create({
      data: {
        orderNumber: `${orderPrefix}REFRESH-${Date.now()}`,
        orderType: "DINE_IN",
        status: "OPEN",
        paymentStatus: "UNPAID",
        tableId: table.id,
        tableNumber: table.name,
        subtotal: 15,
        grandTotal: 15,
      },
    });
    const confirmReview = (snapshot: { orders: { id: string }[]; totalAmount: number }) =>
      confirm(server.baseUrl, token, {
        orderIds: snapshot.orders.map((order) => order.id),
        expectedTotal: snapshot.totalAmount,
        paymentMethod: "PROMPTPAY",
      });
    assert.equal((await confirmReview(initial)).status, 409);

    const refreshed = await review();
    assert.equal(refreshed.totalAmount, 100);
    assert(refreshed.orders.some((order: { id: string }) => order.id === extra.id));

    await prisma.order.update({
      where: { id: extra.id },
      data: { subtotal: 15.5, grandTotal: 15.5 },
    });
    const changedTotal = await confirmReview(refreshed);
    assert.equal(changedTotal.status, 409);
    assert.equal((await changedTotal.json()).totalAmount, 100.5);
    assert.equal(await prisma.order.count({ where: { tableId: table.id, paymentStatus: "PAID" } }), 0);

    const latest = await review();
    assert.equal(latest.totalAmount, 100.5);
    assert.equal((await confirmReview(latest)).status, 200);
    assert.deepEqual(await review(), { orders: [], totalAmount: 0 });
  } finally {
    await server.close();
    await clearFixtures();
  }
});

databaseTest("underpayment rolls back the complete table group", async () => {
  await clearFixtures();
  const token = await createToken();
  const { orders } = await createTableOrders([40, 45]);
  const server = await startTestServer();

  try {
    const response = await confirm(server.baseUrl, token, {
      orderIds: orders.map((order) => order.id),
      paymentMethod: "CASH",
      receivedAmount: 80,
    });
    assert.equal(response.status, 400);
    assert.equal(
      await prisma.order.count({
        where: { id: { in: orders.map((order) => order.id) }, paymentStatus: "PAID" },
      }),
      0,
    );
  } finally {
    await server.close();
    await clearFixtures();
  }
});

databaseTest("two terminals cannot overwrite one grouped payment", async () => {
  await clearFixtures();
  const token = await createToken();
  const { orders } = await createTableOrders([40, 45]);
  const orderIds = orders.map((order) => order.id);
  const server = await startTestServer();

  try {
    const [cash, promptPay] = await Promise.all([
      confirm(server.baseUrl, token, {
        orderIds,
        paymentMethod: "CASH",
        receivedAmount: 100,
        paymentNote: "cash terminal",
      }),
      confirm(server.baseUrl, token, {
        orderIds,
        paymentMethod: "PROMPTPAY",
        paymentNote: "promptpay terminal",
      }),
    ]);
    assert.deepEqual([cash.status, promptPay.status].sort(), [200, 409]);

    const updated = await prisma.order.findMany({
      where: { id: { in: orderIds } },
      orderBy: { id: "asc" },
    });
    assert(updated.every((order) => order.paymentStatus === "PAID"));
    assert.equal(new Set(updated.map((order) => order.paymentMethod)).size, 1);
    assert.equal(new Set(updated.map((order) => order.paymentNote)).size, 1);
    assert.equal(new Set(updated.map((order) => order.paidAt?.toISOString())).size, 1);
  } finally {
    await server.close();
    await clearFixtures();
  }
});
