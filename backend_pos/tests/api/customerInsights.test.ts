import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma";
import { getReportInsights } from "../../src/services/reportInsights.service";
import { signToken } from "../../src/utils/jwt";
import { startTestServer } from "../helpers/httpTestServer";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

after(async () => {
  await prisma.$disconnect();
});

test("customer reporting distinguishes returning buyers, retention and unlinked orders without identifying profiles", async () => {
  assertSafeTestDatabase();
  const server = await startTestServer();
  const key = randomUUID();
  const ids = Array.from({ length: 4 }, () => randomUUID());
  const [returning, absent, older, first] = ids;
  const group = randomUUID();
  const start = new Date("2061-09-19T17:00:00Z");
  const before = new Date(+start - 1);
  const url =
    server.baseUrl + "/api/v1/reports/insights?period=custom&start=2061-09-20&end=2061-09-20";
  async function request(role?: "ADMIN" | "WAITER") {
    return fetch(url, {
      headers: role ? { Authorization: "Bearer " + signToken({ role, sub: key }) } : {},
    });
  }
  let seq = 0;
  async function sale(
    customerId: string | undefined,
    at: Date,
    options: { legacy?: boolean; unpaid?: boolean; cancelled?: boolean; grouped?: boolean } = {},
  ) {
    return prisma.order.create({
      data: {
        orderNumber: key + "-" + ++seq,
        orderType: "TAKEAWAY",
        status: options.cancelled ? "CANCELLED" : "OPEN",
        paymentStatus: options.unpaid ? "UNPAID" : "PAID",
        paymentId: options.grouped ? group : null,
        grandTotal: 12.25,
        subtotal: 12.25,
        createdAt: options.legacy ? at : before,
        paidAt: options.legacy ? null : at,
        ...(customerId ? { customerLink: { create: { customerId } } } : {}),
      },
    });
  }
  try {
    assert.equal((await request()).status, 401);
    assert.equal((await request("WAITER")).status, 403);
    await prisma.customerProfile.createMany({
      data: ids.map((id) => ({ id, name: "Private " + key, isActive: id !== older })),
    });
    await sale(returning, before);
    await sale(absent, before);
    await sale(older, new Date(+before - 86400000));
    await sale(first, before, { cancelled: true });
    await sale(first, before, { unpaid: true });
    await sale(returning, start, { grouped: true });
    await sale(older, start, { legacy: true });
    await sale(first, start, { grouped: true });
    const duplicate = await sale(first, new Date(+start + 86400000 - 1));
    await sale(absent, new Date(+start + 86400000));
    await sale(undefined, start);
    await sale(absent, start, { unpaid: true });
    await sale(absent, start, { cancelled: true });
    const res = await request("ADMIN");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    const { data } = await res.json();
    assert.deepEqual(data.customers, {
      buyers: 3,
      firstTime: 1,
      returning: 2,
      linkedOrders: 4,
      unlinkedOrders: 1,
      linkedGross: 49,
      linkedPercent: 80,
      previousBuyers: 2,
      retained: 1,
      retentionPercent: 50,
    });
    for (const id of [...ids, key]) assert(!JSON.stringify(data).includes(id));
    await prisma.customerOrder.delete({ where: { orderId: duplicate.id } });
    const updated = (await (await request("ADMIN")).json()).data;
    assert.equal(updated.customers.linkedOrders, 3);
    assert.equal(updated.customers.buyers, 3);
    assert.equal(updated.customers.unlinkedOrders, 2);
    assert.equal(updated.summary.revenue, data.summary.revenue);
  } finally {
    await server.close();
    await prisma.order.deleteMany({ where: { orderNumber: { startsWith: key } } });
    await prisma.customerProfile.deleteMany({ where: { id: { in: ids } } });
  }
});

test("loyalty activity balances across shop midnight, refund corrections and later reward reversals", async () => {
  assertSafeTestDatabase();
  const range = { start: "2062-07-15", end: "2062-07-15" };
  const customerId = randomUUID(),
    orderId = randomUUID();
  const start = new Date("2062-07-14T17:00:00Z"),
    before = new Date(+start - 1),
    after = new Date(+start + 86400000);
  const prior = await getReportInsights(range);
  try {
    await prisma.customerProfile.create({
      data: {
        id: customerId,
        name: "Fictional",
        membership: { create: { joinedAt: start, active: false } },
      },
    });
    await prisma.order.create({
      data: {
        id: orderId,
        orderNumber: orderId,
        orderType: "TAKEAWAY",
        paymentStatus: "PAID",
        grandTotal: 200,
        subtotal: 200,
        createdAt: before,
        paidAt: before,
        loyaltySale: { create: { customerId, spendPerPoint: 10, points: 16 } },
      },
    });
    const redeemed = await prisma.loyaltyEntry.create({
      data: {
        customerId,
        action: "REDEEM",
        reward: "Earlier reward",
        points: -5,
        createdAt: before,
      },
    });
    await prisma.loyaltyEntry.createMany({
      data: [
        { customerId, action: "EARN", points: 20, createdAt: before, orderId },
        { customerId, action: "REFUND", points: -6, createdAt: start, orderId },
        { customerId, action: "RESTORE", points: 2, createdAt: start, orderId },
        {
          customerId,
          action: "REDEEM",
          reward: "Gift",
          points: -7,
          createdAt: new Date(+after - 1),
        },
        {
          customerId,
          action: "UNDO",
          reward: "Earlier reward",
          points: 5,
          reversesId: redeemed.id,
          createdAt: start,
        },
        { customerId, action: "REDEEM", reward: "Future", points: -1, createdAt: after },
      ],
    });
    const { loyalty, customers } = await getReportInsights(range);
    assert.equal(customers.linkedPercent, null);
    assert.equal(customers.retentionPercent, null);
    assert.equal(loyalty.enrollments, 1);
    assert.equal(loyalty.opening, prior.loyalty.opening + 15);
    assert.equal(loyalty.adjustments, -4);
    assert.equal(loyalty.earned, 0);
    assert.equal(loyalty.redemptions, 1);
    assert.equal(loyalty.reversals, 1);
    assert.equal(loyalty.redeemed, 7);
    assert.equal(loyalty.restored, 5);
    assert.equal(
      loyalty.closing,
      loyalty.opening + loyalty.earned + loyalty.adjustments - loyalty.redeemed + loyalty.restored,
    );
    assert.deepEqual(loyalty.rewards, [
      { name: "Gift", redemptions: 1, reversals: 0, pointsSpent: 7 },
      { name: "Earlier reward", redemptions: 0, reversals: 1, pointsSpent: -5 },
    ]);
    const next = await getReportInsights({ start: "2062-07-16", end: "2062-07-16" });
    assert.equal(next.loyalty.opening, loyalty.closing);
    assert.equal(next.loyalty.closing, loyalty.closing - 1);
  } finally {
    await prisma.loyaltyEntry.deleteMany({ where: { customerId, action: "UNDO" } });
    await prisma.loyaltyEntry.deleteMany({ where: { customerId } });
    await prisma.loyaltySale.deleteMany({ where: { orderId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.loyaltyMember.deleteMany({ where: { customerId } });
    await prisma.customerProfile.deleteMany({ where: { id: customerId } });
  }
});
