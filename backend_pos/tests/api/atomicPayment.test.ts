import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import {
  addOrderItem,
  cancelOrderItems,
  listPublicOrdersByIds,
} from "../../src/services/order.service";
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

databaseTest(
  "payment review refreshes every open unpaid order and rejects a changed total",
  async () => {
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
      assert.deepEqual(
        initial.orders.map((order: { id: string }) => order.id),
        [oldOrder!.id, currentOrder!.id],
      );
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
      assert.equal(
        await prisma.order.count({ where: { tableId: table.id, paymentStatus: "PAID" } }),
        0,
      );

      const latest = await review();
      assert.equal(latest.totalAmount, 100.5);
      assert.equal((await confirmReview(latest)).status, 200);
      assert.deepEqual(await review(), { orders: [], totalAmount: 0 });
      const next = await prisma.order.create({
        data: {
          orderNumber: orderPrefix + "NEXT-" + Date.now(),
          tableId: table.id,
          orderType: "DINE_IN",
          status: "OPEN",
          paymentStatus: "UNPAID",
          subtotal: 120,
          grandTotal: 120,
        },
      });
      // An old register must never be redirected to the next seating.
      const oldReview = await review();
      assert.equal(oldReview.orders.length, 0);
      assert.equal(oldReview.totalAmount, 0);
      const newReview = await fetch(server.baseUrl + "/api/v1/payments/" + next.id + "/review", {
        headers: { Authorization: "Bearer " + token },
      });
      assert.equal((await newReview.json()).data.totalAmount, 120);
      assert.equal((await confirmReview(latest)).status, 409);
      assert.equal(
        (await prisma.order.findUniqueOrThrow({ where: { id: next.id } })).paymentStatus,
        "UNPAID",
      );
    } finally {
      await server.close();
      await clearFixtures();
    }
  },
);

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

databaseTest(
  "same-time order history crosses cursor boundaries without omissions or repeats",
  async () => {
    await clearFixtures();
    const token = await createToken();
    const { table, orders } = await createTableOrders([1, 2, 3, 4, 5]);
    const server = await startTestServer();
    try {
      await prisma.order.updateMany({
        where: { tableId: table.id },
        data: { createdAt: new Date("2026-01-01T09:00:00Z") },
      });
      const seen: string[] = [];
      let cursor = "";
      for (let page = 0; page < 3; page++) {
        const response = await fetch(
          `${server.baseUrl}/api/v1/orders?tableId=${table.id}&limit=2${cursor ? "&cursor=" + cursor : ""}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        assert.equal(response.status, 200);
        const body = await response.json();
        seen.push(...body.data.map((o: { id: string }) => o.id));
        cursor = body.nextCursor;
      }
      assert.equal(cursor, null);
      assert.deepEqual(
        seen,
        orders
          .map((o) => o.id)
          .sort()
          .reverse(),
      );
    } finally {
      await server.close();
      await clearFixtures();
    }
  },
);

databaseTest(
  "admin adjustments replace line shares and protect reviewed group totals",
  async () => {
    await clearFixtures();
    const token = await createToken();
    const waiter = signToken({ sub: "waiter", role: "WAITER" });
    const { orders } = await createTableOrders([45, 40]);
    const ids = orders.map((o) => o.id);
    const line = await prisma.orderItem.create({
      data: {
        orderId: ids[0]!,
        manualName: "First",
        quantity: 2,
        unitPrice: 20,
        boxFeeTotal: 5,
        lineTotal: 45,
      },
    });
    await prisma.orderItem.create({
      data: { orderId: ids[1]!, manualName: "Second", quantity: 1, unitPrice: 40, lineTotal: 40 },
    });
    const server = await startTestServer();
    const api = async (path: string, method = "GET", body?: unknown, actor = token) => {
      const r = await fetch(server.baseUrl + "/api/v1/payments/" + path, {
        method,
        headers: { Authorization: "Bearer " + actor, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: r.status, ...(await r.json()) };
    };
    const name = "Discount fixture " + line.id;
    try {
      const path = ids[0] + "/discount";
      const review = async () => (await api(ids[0] + "/review")).data;
      const version = (await review()).discountVersion;
      const rule = { kind: "PERCENT", value: 10 };
      const input = {
        itemId: null,
        version,
        adjustment: { kind: "CUSTOM", reason: "Counter offer", rule },
      };
      assert.equal((await api(path, "PATCH", input, waiter)).status, 403);
      assert.equal((await api("promotions", "GET", undefined, waiter)).status, 403);
      const preview = await api(path + "/preview", "POST", input);
      assert.equal(preview.status, 200, preview.message);
      assert.equal(preview.data.after, 77);
      assert.equal((await review()).totalAmount, 85);
      const attempts = await Promise.all([api(path, "PATCH", input), api(path, "PATCH", input)]);
      assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
      const cash = { orderIds: ids, paymentMethod: "CASH", receivedAmount: 100, expectedTotal: 85 };
      assert.equal((await confirm(server.baseUrl, token, cash)).status, 409);
      const modify = async (adjustment: unknown, itemId: string | null = null) =>
        api(path, "PATCH", { version: (await review()).discountVersion, itemId, adjustment });
      const custom = (kind: string, value: number) => ({
        kind: "CUSTOM",
        reason: "Adjustment",
        rule: { kind, value },
      });
      assert.equal((await modify(custom("FIXED", 80))).status, 400);
      assert.equal((await modify(custom("UNIT_PRICE", 15))).status, 400);
      assert.equal((await modify(custom("UNIT_PRICE", 15), line.id)).data.totalAmount, 71);
      assert.equal(
        (await modify({ kind: "CLEAR", reason: "Correction" }, line.id)).data.totalAmount,
        81,
      );
      const { today } = (await api("promotions")).data;
      const saved = await api("promotions", "POST", {
        name,
        startsOn: today,
        endsOn: today,
        rule: { kind: "FIXED", value: 5.01 },
      });
      assert.equal(saved.status, 201, saved.message);
      const promo = saved.data.offers.find((p: { name: string }) => p.name === name);
      const offer = { kind: "PROMOTION", promotionId: promo.id };
      const scheduled = await api("promotions", "POST", {
        name,
        startsOn: "9999-01-01",
        endsOn: "9999-02-01",
        rule,
      });
      const future = scheduled.data.offers.find(
        (p: { name: string; startsOn: string }) => p.name === name && p.startsOn === "9999-01-01",
      );
      assert.equal((await modify({ kind: "PROMOTION", promotionId: future.id })).status, 409);
      const result = await modify(offer);
      assert.equal(result.data.totalAmount, 79.99);
      assert.deepEqual(
        result.data.orders.map((o: any) => Number(o.discountAmount)).sort(),
        [2.5, 2.51],
      );
      assert.equal((await api("promotions/" + promo.id + "/disable", "PATCH")).status, 200);
      assert.equal((await modify(offer)).status, 409);
      const timeline = await (
        await fetch(server.baseUrl + "/api/v1/staff-activity?area=Order", {
          headers: { Authorization: "Bearer " + token },
        })
      ).json();
      const entry = timeline.data.events.find(
        (e: any) => e.entityId === ids[0] && e.adjustment?.reason === name,
      );
      assert.equal(Number(entry.adjustment.from), 45);
      assert.equal(entry.details, undefined);
      assert.equal(
        (await confirm(server.baseUrl, token, { ...cash, expectedTotal: 79.99 })).status,
        200,
      );
      assert.equal((await api(path, "PATCH", input)).status, 409);
      assert.equal(
        await prisma.auditEvent.count({ where: { entityId: ids[0], action: "DISCOUNT_APPLIED" } }),
        3,
      );
    } finally {
      await server.close();
      const offers = await prisma.salesPromotion.findMany({ where: { name } });
      await prisma.auditEvent.deleteMany({
        where: { entityId: { in: ids.concat(offers.map((p) => p.id)) } },
      });
      await prisma.salesPromotion.deleteMany({ where: { name } });
      await clearFixtures();
    }
  },
);

databaseTest(
  "new lines keep their price and cancelled discounts leave the active bill",
  async () => {
    await clearFixtures();
    const { orders } = await createTableOrders([40]);
    const id = orders[0]!.id;
    const token = await createToken();
    const server = await startTestServer();
    try {
      const original = await prisma.orderItem.create({
        data: { orderId: id, manualName: "Original", quantity: 1, unitPrice: 40, lineTotal: 40 },
      });
      const base = server.baseUrl + "/api/v1/payments/" + id;
      const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
      const version = (await (await fetch(base + "/review", { headers })).json()).data
        .discountVersion;
      const response = await fetch(base + "/discount", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          itemId: null,
          version,
          adjustment: { kind: "CUSTOM", reason: "Fixture", rule: { kind: "PERCENT", value: 12.5 } },
        }),
      });
      assert.equal(response.status, 200);
      await addOrderItem(id, {
        type: "CUSTOM",
        name: "New",
        unitPrice: 20,
        quantity: 1,
        printToKitchen: false,
      });
      const [snapshot] = await listPublicOrdersByIds([id]);
      assert.equal(Number(snapshot.grandTotal), 55);
      assert.equal(Number(snapshot.discountAmount), 5);
      assert.equal(Number(snapshot.items.find((i: any) => i.id === original.id).lineTotal), 35);
      assert.ok(!JSON.stringify(snapshot).includes("Fixture"));
      const changed = await cancelOrderItems(id, [original.id]);
      assert.equal(Number(changed.discountAmount), 0);
      assert.equal(Number(changed.grandTotal), 20);
    } finally {
      await server.close();
      await prisma.auditEvent.deleteMany({ where: { entityId: id } });
      await clearFixtures();
    }
  },
);
