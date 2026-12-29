import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { getOrderGroupPaymentReview } from "../../src/services/payment.service";
import { applyRefund } from "../../src/services/stripeRefund.service";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";

const actorId = randomUUID(),
  categoryId = randomUUID(),
  menuItemId = randomUUID();
const admin = signToken({ sub: actorId, role: "ADMIN" }),
  waiter = signToken({ sub: actorId, role: "WAITER" });
const customerIds: string[] = [],
  orderIds: string[] = [];
const rules = {
  version: 0,
  enabled: true,
  spendPerPoint: 10,
  tiers: [
    { name: "Member", points: 0 },
    { name: "Gold", points: 10 },
  ],
  rewards: [{ name: "Gift", points: 7 }],
};
const program = "loyalty/program";
let server: TestServer;
let ownsProgram = false;
before(async () => {
  assertSafeTestDatabase();
  assert.equal(await prisma.loyaltyProgram.count(), 0, "A clean test program is required");
  ownsProgram = true;
  server = await startTestServer();
  await prisma.category.create({
    data: { id: categoryId, nameEn: categoryId, nameTh: "Test", nameMy: "Test" },
  });
  await prisma.menuItem.create({
    data: {
      id: menuItemId,
      categoryId,
      nameEn: "Test",
      nameTh: "Test",
      nameMy: "Test",
      sendToKitchen: false,
      price: 60,
    },
  });
});
after(async () => {
  assertSafeTestDatabase();
  const customerId = { in: customerIds },
    orderId = { in: orderIds };
  await prisma.loyaltyEntry.deleteMany({ where: { customerId, action: "UNDO" } });
  await prisma.loyaltyEntry.deleteMany({ where: { customerId } });
  await prisma.loyaltySale.deleteMany({ where: { orderId } });
  await prisma.loyaltyMember.deleteMany({ where: { customerId } });
  if (ownsProgram) await prisma.loyaltyProgram.deleteMany({ where: { id: "shop" } });
  await prisma.stripeRefund.deleteMany({ where: { payment: { orderId } } });
  await prisma.stripePayment.deleteMany({ where: { orderId } });
  await prisma.retailReturn.deleteMany({ where: { actorId } });
  await prisma.order.deleteMany({ where: { id: orderId } });
  await prisma.customerProfile.deleteMany({ where: { id: customerId } });
  await prisma.menuItem.deleteMany({ where: { id: menuItemId } });
  await prisma.category.deleteMany({ where: { id: categoryId } });
  await prisma.auditEvent.deleteMany({ where: { actorId } });
  await server?.close();
  await prisma.$disconnect();
});
async function api(path: string, body?: unknown, method = body ? "POST" : "GET", token = admin) {
  const r = await fetch(server.baseUrl + "/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: r.status, cache: r.headers.get("cache-control"), ...((await r.json()) as any) };
}
async function profile() {
  const { id } = await prisma.customerProfile.create({ data: { name: randomUUID() } });
  customerIds.push(id);
  return id;
}
async function order(id: string, total = 120, session?: string) {
  const sale = await prisma.order.create({
    data: {
      orderNumber: randomUUID(),
      orderType: session ? "DELIVERY" : "TAKEAWAY",
      deliverySessionId: session ?? null,
      grandTotal: total,
      subtotal: total,
      customerLink: { create: { customerId: id } },
      items: {
        create: {
          menuItemId,
          quantity: 2,
          unitPrice: total / 2,
          lineTotal: total,
          trackedAtSale: !session,
          soldSku: session ? null : "TEST",
          sendToKitchen: false,
        },
      },
    },
    include: { items: true, customerLink: true },
  });
  orderIds.push(sale.id);
  return sale;
}
const path = (id: string) => "loyalty/members/" + id;
const view = async (id: string) => (await api(path(id))).data;
const command = (data: any, action: string, fields = {}) => ({
  action,
  programVersion: data.program.version,
  profileVersion: data.profileVersion,
  memberVersion: data.member?.version ?? 0,
  ...fields,
});
async function change(id: string, action: string, fields = {}) {
  const result = await api(path(id), command(await view(id), action, fields));
  assert.equal(result.status, 200, result.message);
  return result.data;
}
const settle = (id: string, total = 120) =>
  api(
    "payments/confirm",
    { orderIds: [id], expectedTotal: total, paymentMethod: "CASH", receivedAmount: total },
    "PATCH",
    waiter,
  );
async function configure(values = {}) {
  const current = (await api(program)).data;
  const result = await api(program, { ...current, ...values }, "PUT");
  assert.equal(result.status, 200, result.message);
}

test("program is private, off by default and validates tier, price, reward and revision rules", async () => {
  const id = await profile();
  assert.equal((await api(program, undefined, "GET", "")).status, 401);
  assert.equal((await api(path(id), undefined, "GET", waiter)).status, 403);
  assert.equal((await api(program, rules, "PUT", waiter)).status, 403);
  assert.equal((await view(id)).program.enabled, false);
  assert.equal((await api(path(id), command(await view(id), "ENROLL"))).status, 409);
  const first = await order(id);
  assert.equal((await settle(first.id)).status, 200);
  for (const edit of [
    { spendPerPoint: 0 },
    { spendPerPoint: 1.111 },
    { tiers: [] },
    { tiers: [{ name: "Gold", points: 1 }] },
    { tiers: [...rules.tiers, { name: "Another", points: 5 }] },
    { rewards: [...rules.rewards, { name: "gift", points: 9 }] },
    { rewards: [{ name: "Free", points: 0 }] },
  ]) {
    assert.equal((await api(program, { ...rules, ...edit }, "PUT")).status, 400);
  }
  const writes = await Promise.all([api(program, rules, "PUT"), api(program, rules, "PUT")]);
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
  const joined = await change(id, "ENROLL");
  assert.equal(joined.member.balance, 0);
  assert.match((await api(path(id))).cache, /no-store/);
  assert.equal(
    (await api(path(id), command(joined, "REDEEM", { reward: "Gift", points: 0 }))).status,
    400,
  );
  assert.equal((await api(path(id), command(joined, "REDEEM", { reward: "Gift" }))).status, 409);
  await change(id, "PAUSE");
  assert.equal((await settle((await order(id)).id)).status, 200);
  assert.equal((await change(id, "RESUME")).member.balance, 0);
  await prisma.customerProfile.update({ where: { id }, data: { isActive: false } });
  assert.equal((await api(path(id), command(await view(id), "PAUSE"))).status, 409);
  assert.equal((await settle((await order(id)).id)).status, 200);
  assert.equal((await view(id)).entries.length, 0);
});

test("settlement, duplicate redemption, tier progress, cumulative returns, negative balance and undo", async () => {
  await configure(rulesWithoutVersion());
  const id = await profile(),
    other = await profile();
  await change(id, "ENROLL");
  await change(other, "ENROLL");
  const sale = await order(id);
  assert.equal((await view(id)).member.balance, 0);
  const payments = await Promise.all([settle(sale.id), settle(sale.id)]);
  assert.equal(payments.filter((p) => p.status === 200).length, 1);
  const paid = await view(id);
  assert.equal(paid.member.balance, 12);
  assert.equal(paid.member.tier.name, "Gold");
  const redeem = command(paid, "REDEEM", { reward: "Gift" });
  assert.equal((await api(path(id), redeem, "POST", waiter)).status, 403);
  const attempts = await Promise.all([api(path(id), redeem), api(path(id), redeem)]);
  assert.deepEqual(attempts.map((a) => a.status).sort(), [200, 409]);
  const spent = await view(id);
  assert.equal(spent.member.balance, 5);
  assert.equal(spent.member.earned, 12);
  assert.equal(spent.member.tier.name, "Gold");
  const entryId = spent.entries[0].id;
  assert.equal(
    (await api(path(other), command(await view(other), "UNDO", { entryId }))).status,
    409,
  );
  await configure({ spendPerPoint: 5, rewards: [], enabled: false });
  for (let i = 0; i < 2; i++) {
    const returned = await api("orders/" + sale.id + "/returns", {
      itemId: sale.items[0]!.id,
      quantity: 1,
      expectedReturned: i,
      restock: false,
      replacementSku: null,
    });
    assert.equal(returned.status, 201, returned.message);
    const updated = await view(id);
    assert.equal(updated.member.balance, i === 0 ? -1 : -7);
    assert.equal(updated.member.tier.name, "Member");
  }
  const undo = await change(id, "UNDO", { entryId });
  assert.equal(undo.member.balance, 0);
  assert.equal(undo.entries[0].reward, "Gift");
  assert.equal((await api(path(id), command(undo, "UNDO", { entryId }))).status, 409);
  await configure(rulesWithoutVersion());
});
function rulesWithoutVersion() {
  return {
    enabled: true,
    spendPerPoint: rules.spendPerPoint,
    rewards: rules.rewards,
    tiers: rules.tiers,
  };
}

test("a link correction transfers remaining points once and refund reversals restore the saved rate", async () => {
  await configure(rulesWithoutVersion());
  const id = await profile(),
    other = await profile();
  await change(id, "ENROLL");
  await change(other, "ENROLL");
  const sale = await order(id, 99.99);
  assert.equal((await settle(sale.id, 99.99)).status, 200);
  const relink = { expectedLinkId: sale.customerLink!.id, customer: { id: other, version: 1 } };
  const endpoint = "customers/orders/" + sale.id;
  const moved = await api(endpoint, relink, "PUT");
  assert.equal(moved.status, 200, moved.message);
  assert.equal((await api(endpoint, relink, "PUT")).status, 409);
  assert.equal((await view(id)).member.balance, 0);
  assert.equal((await view(other)).member.balance, 9);
  const charge = randomUUID(),
    intent = randomUUID();
  await prisma.stripePayment.create({
    data: {
      orderId: sale.id,
      chargeId: charge,
      intentId: intent,
      amount: 9999,
      promptPay: false,
      paidAt: new Date(),
      expiresAt: new Date(),
      status: "PAID",
    },
  });
  const refund = {
    charge,
    payment_intent: intent,
    status: "succeeded",
    currency: "thb",
    amount: 1200,
    id: randomUUID(),
  };
  await applyRefund(refund as any);
  await applyRefund(refund as any);
  assert.equal((await view(other)).member.balance, 8);
  await applyRefund({ ...refund, status: "failed" } as any);
  assert.equal((await view(other)).member.balance, 9);
  assert.equal(
    (await api(endpoint, { expectedLinkId: moved.data.id, customer: null }, "PUT")).status,
    200,
  );
  assert.equal((await view(other)).member.balance, 0);
});

test("shared bills award only on final collection and reduce loyalty proportionally", async () => {
  await configure(rulesWithoutVersion());
  const first = await profile(),
    second = await profile(),
    session = randomUUID();
  await change(first, "ENROLL");
  await change(second, "ENROLL");
  const a = await order(first, 60, session);
  await order(second, 40, session);
  const split = "payments/" + a.id + "/split";
  async function pay(amount: number) {
    const review = await getOrderGroupPaymentReview(a.id);
    const result = await api(split, {
      requestId: randomUUID(),
      version: review.discountVersion,
      previousId: review.split?.tenders[0]?.id ?? null,
      amount,
      share: { mode: "CUSTOM" },
      tender: { method: "PROMPTPAY", verified: true },
    });
    assert.equal(result.status, 200, result.message);
    return result.data;
  }
  const partial = await pay(50);
  assert.equal((await view(first)).member.balance, 0);
  await pay(50);
  assert.equal((await view(first)).member.balance, 6);
  assert.equal((await view(second)).member.balance, 4);
  const result = await api(split + "/return", {
    requestId: randomUUID(),
    tenderId: partial.review.split.tenders[0].id,
    amount: 50,
    expectedRemaining: 50,
    reason: "Example",
    returned: true,
    action: "REFUND",
  });
  assert.equal(result.status, 200, result.message);
  assert.equal((await view(first)).member.balance, 3);
  assert.equal((await view(second)).member.balance, 2);
});

test("only the reviewed reward rules can be used and history pages keep their boundaries", async () => {
  await configure(rulesWithoutVersion());
  const id = await profile();
  await change(id, "ENROLL");
  const sale = await order(id);
  assert.equal((await settle(sale.id)).status, 200);
  const old = await view(id);
  await configure({ rewards: [{ name: "Gift", points: 5 }] });
  assert.equal((await api(path(id), command(old, "REDEEM", { reward: "Gift" }))).status, 409);
  for (let i = 0; i < 8; i++) {
    const redeemed = await change(id, "REDEEM", { reward: "Gift" });
    assert.equal(redeemed.member.balance, 7);
    await change(id, "UNDO", { entryId: redeemed.entries[0].id });
  }
  const first = await view(id);
  assert.equal(first.entries.length, 15);
  const second = (await api(path(id) + "?before=" + first.nextCursor)).data;
  assert.equal(second.nextCursor, null);
  assert.equal(second.entries[1].action, "EARN");
  assert.equal(new Set([...first.entries, ...second.entries].map((e) => e.id)).size, 17);
  assert.equal((await api(path(id) + "?before=-2")).status, 400);
});
