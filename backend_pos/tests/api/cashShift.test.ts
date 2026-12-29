import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { startTestServer } from "../helpers/httpTestServer";
import { assertSafeTestDatabase, createSecurityUser } from "../helpers/testDatabase";

const databaseTest =
  process.env.NODE_ENV === "test" && /test/i.test(process.env.DATABASE_URL ?? "")
    ? test
    : test.skip;

databaseTest(
  "a shared drawer reconciles real payment groups with guarded movements and closes once",
  async () => {
    assertSafeTestDatabase();
    const key = randomUUID();
    const server = await startTestServer();
    const admin = await createSecurityUser("ADMIN", key + "@drawer.test");
    const waiter = await createSecurityUser("WAITER", key + "-waiter@drawer.test");
    const token = signToken({ sub: admin.id, role: "ADMIN" });
    const staff = signToken({ sub: waiter.id, role: "WAITER" });
    const table = await prisma.table.create({ data: { name: "Shift " + key.slice(0, 8) } });
    const request = async (suffix = "", body?: unknown, user = token) => {
      const res = await fetch(server.baseUrl + "/api/v1/cash-shifts" + suffix, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(user ? { Authorization: "Bearer " + user } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const json = await res.json();
      return { status: res.status, data: json.data, message: json.message };
    };
    async function pay(method: "CASH" | "PROMPTPAY", amounts: number[]) {
      const orders = await Promise.all(
        amounts.map((amount) =>
          prisma.order.create({
            data: {
              tableId: table.id,
              tableNumber: table.name,
              orderNumber: randomUUID(),
              subtotal: amount,
              grandTotal: amount,
              orderType: "DINE_IN",
              paymentStatus: "UNPAID",
              status: "OPEN",
            },
          }),
        ),
      );
      const res = await fetch(server.baseUrl + "/api/v1/payments/confirm", {
        method: "PATCH",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod: method,
          orderIds: orders.map((o) => o.id),
          ...(method === "CASH" ? { receivedAmount: 200 } : {}),
        }),
      });
      assert.equal(res.status, 200, await res.text());
    }
    try {
      assert.equal((await request("", undefined, "")).status, 401);
      assert.equal((await request("", undefined, staff)).status, 403);
      const open = { requestId: key, openingFloat: 100 };
      assert.equal((await request("", open, staff)).status, 403);
      assert.equal((await request("", { ...open, openingFloat: 1.005 })).status, 400);
      assert.equal((await request("", { ...open, openedBy: waiter.id })).status, 400);
      await pay("CASH", [10]);
      const attempts = await Promise.all([
        request("", open),
        request("", { ...open, requestId: randomUUID() }),
      ]);
      assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
      const id = attempts.find((r) => r.status === 200)!.data.id;
      const shift = await prisma.cashShift.findUniqueOrThrow({ where: { id } });
      assert.equal((await request("", { ...open, requestId: shift.openRequest })).data.id, id);
      assert.equal(
        (await request("", { requestId: shift.openRequest, openingFloat: 80 })).status,
        409,
      );
      await pay("CASH", [42.15, 60.05]);
      await pay("PROMPTPAY", [30]);
      const initial = (await request()).data;
      assert.equal(initial.shift.cashSales, 102.2);
      assert.equal(initial.shift.promptPay, 30);
      assert.equal(initial.shift.expectedCash, 202.2);
      assert.equal(initial.shift.revision, 2);
      assert.equal(initial.movements.length, 2);
      assert.ok(initial.movements.every((row: any) => row.paymentId && row.actor === admin.name));
      assert.equal(
        (await request("/" + id + "/close", { countedCash: 202.2, revision: 1 })).status,
        409,
      );
      const path = "/" + id + "/movements";
      const move = {
        requestId: randomUUID(),
        revision: 2,
        amount: 5.5,
        kind: "CASH_IN",
        reason: "Extra coins",
      };
      assert.equal((await request(path, move, staff)).status, 403);
      for (const invalid of [
        { kind: "CASH" },
        { amount: 0 },
        { amount: -1 },
        { reason: " " },
        { amount: 0.111 },
      ])
        assert.equal((await request(path, { ...move, ...invalid })).status, 400);
      assert.equal((await request(path, { ...move, kind: "CASH_OUT", amount: 203 })).status, 400);
      const pair = await Promise.all([request(path, move), request(path, move)]);
      assert.equal(pair[0]!.status, 200);
      assert.equal(pair[0]!.data.id, pair[1]!.data.id);
      assert.equal((await request(path, { ...move, amount: 9 })).status, 409);
      assert.equal((await request(path, { ...move, requestId: randomUUID() })).status, 409);
      for (const [revision, kind] of [
        [3, "CASH_OUT"],
        [4, "CASH_REFUND"],
      ] as const) {
        assert.equal(
          (await request(path, { ...move, kind, revision, requestId: randomUUID() })).status,
          200,
        );
      }
      const closePath = "/" + id + "/close";
      const close = { countedCash: 196, revision: 5 };
      assert.equal((await request(closePath, close, staff)).status, 403);
      assert.equal((await request(closePath, close)).status, 200);
      assert.equal((await request(closePath, close)).status, 200);
      assert.equal((await request(closePath, { ...close, countedCash: 200 })).status, 409);
      assert.equal(
        (await request(path, { ...move, revision: 5, requestId: randomUUID() })).status,
        409,
      );
      await pay("CASH", [15]);
      const view = (await request("?shiftId=" + id)).data;
      assert.equal(view.activeId, null);
      assert.equal(view.shift.variance, -0.7);
      assert.equal(view.shift.expectedCash, 196.7);
      assert.equal(view.history[0].id, id);
      assert.equal(view.movements.length, 5);
      assert.equal(view.movements[0].kind, "CASH_REFUND");
      assert.equal((await request("?shiftId=" + id + "&before=3")).data.movements.length, 2);
      const events = await prisma.auditEvent.findMany({
        where: { entityId: id, entityType: "CashShift" },
      });
      assert.equal(events.length, 5);
      assert.ok(!JSON.stringify(events).includes("Extra coins"));
    } finally {
      await server.close();
      await prisma.cashMovement.deleteMany({ where: { shift: { openedBy: admin.id } } });
      await prisma.cashShift.deleteMany({ where: { openedBy: admin.id } });
      await prisma.auditEvent.deleteMany({ where: { actorId: admin.id } });
      await prisma.order.deleteMany({ where: { tableId: table.id } });
      await prisma.table.delete({ where: { id: table.id } });
      await prisma.user.deleteMany({ where: { id: { in: [admin.id, waiter.id] } } });
    }
  },
);
