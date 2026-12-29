import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { deleteTable } from "../../src/services/table.service";
import {
  claimPrintJobs,
  getIncompletePrintJobs,
  listAvailablePrintJobs,
} from "../../src/services/printJob.service";
import { openShift } from "../../src/services/cashShift.service";
import { getReportInsights } from "../../src/services/reportInsights.service";
import { getOrderGroupPaymentReview } from "../../src/services/payment.service";
import { cancelOrder, addOrderItem } from "../../src/services/order.service";
import { receiptHistory, enqueueReceipt } from "../../src/services/receipt.service";
import { shopDateLabel } from "../../src/utils/shopCalendar";
import { startTestServer } from "../helpers/httpTestServer";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

test("sequential settlement, operator access, refunds, receipts and reconciliation", async (t) => {
  assertSafeTestDatabase();
  const actor = randomUUID();
  const table = await prisma.table.create({ data: { name: "Split " + actor.slice(0, 8) } });
  const server = await startTestServer();
  const admin = signToken({ sub: actor, role: "ADMIN" });
  const waiter = signToken({ sub: actor, role: "WAITER" });
  const day = shopDateLabel(new Date());
  const report = () => getReportInsights({ start: day, end: day });
  const shift = await openShift({ openingFloat: 100, requestId: actor }, actor);
  async function create(total: number) {
    return prisma.order.create({
      data: {
        orderType: "DINE_IN",
        orderNumber: randomUUID(),
        tableId: table.id,
        grandTotal: total,
        subtotal: total,
        items: { create: { manualName: "Test", unitPrice: total, lineTotal: total, quantity: 1 } },
      },
      include: { items: true },
    });
  }
  async function api(id: string, body: unknown, token = waiter, path = "/split", method = "POST") {
    const r = await fetch(server.baseUrl + "/api/v1/payments/" + id + path, {
      method,
      headers: { Authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  }
  const custom = { mode: "CUSTOM" };
  const qr = { method: "PROMPTPAY", verified: true };
  function request(review: any, amount: number, share: unknown = custom, tender: unknown = qr) {
    return {
      requestId: randomUUID(),
      previousId: review.split?.tenders.at(-1)?.id ?? null,
      version: review.discountVersion,
      amount,
      share,
      tender,
    };
  }
  const receipt = {
    previousJobId: null,
    confirmed: true as const,
    paperSize: "58mm" as const,
    receiptLanguage: "EN" as const,
  };
  try {
    await t.test(
      "a stale tab, repeated request or ordinary confirm cannot charge a partial bill again",
      async () => {
        const before = await report();
        const a = await create(60),
          b = await create(40);
        const initial = await getOrderGroupPaymentReview(a.id);
        const body = request(initial, 30, custom, { method: "CASH", received: 50 });
        assert.equal((await api(a.id, { ...body, amount: 0 })).status, 400);
        assert.equal((await api(a.id, { ...body, amount: 51 })).status, 400);
        const attempts = await Promise.all([api(a.id, body), api(a.id, body)]);
        assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
        const review = await getOrderGroupPaymentReview(b.id);
        assert.equal(review.split?.remaining, 70);
        assert.equal(review.orders[0]?.paymentStatus, "UNPAID");
        assert.equal((await report()).summary.revenue, before.summary.revenue);
        assert.equal((await api(a.id, request(initial, 30))).status, 409);
        assert.equal((await api(b.id, request(review, 71))).status, 400);
        assert.equal(
          (
            await api(
              "confirm",
              { orderIds: [a.id, b.id], paymentMethod: "CASH", receivedAmount: 100 },
              waiter,
              "",
              "PATCH",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await api(
              b.id,
              {
                version: review.discountVersion,
                itemId: null,
                adjustment: {
                  kind: "CUSTOM",
                  reason: "test",
                  rule: { kind: "PERCENT", value: 10 },
                },
              },
              admin,
              "/discount",
              "PATCH",
            )
          ).status,
          409,
        );
        await assert.rejects(deleteTable(table.id), /split payment/);
        await assert.rejects(cancelOrder(a.id));
        await assert.rejects(
          addOrderItem(b.id, { type: "CUSTOM", name: "Test", quantity: 1, unitPrice: 4 }),
        );
        const share = review.split!.tenders[0]!;
        assert.equal((await receiptHistory(a.id, false)).documents.length, 1);
        await assert.rejects(enqueueReceipt(a.id, actor, { ...receipt, documentId: "payment" }));
        const partial = await enqueueReceipt(b.id, actor, { ...receipt, documentId: share.id });
        assert.equal((partial.payload as any).shareReceipt.amount, 3000);
        const printerId = randomUUID();
        await prisma.printJob.update({ where: { id: partial.id }, data: { printerId } });
        const worker = { printerId, androidDeviceId: "demo-device", refundReceipts: true };
        assert.equal((await listAvailablePrintJobs(worker)).length, 0);
        assert.equal((await getIncompletePrintJobs(worker)).length, 0);
        assert.equal((await claimPrintJobs(worker)).length, 0);
        assert.equal((await claimPrintJobs({ ...worker, splitReceipts: true }))[0]?.id, partial.id);
        const done = await api(b.id, request(review, 70));
        assert.equal(done.status, 200, done.message);
        assert.equal(done.data.payment.paymentMethod, "SPLIT");
        assert.equal(done.data.payment.orders.length, 2);
        assert.equal(done.data.payment.changeAmount, 20);
        const full = await enqueueReceipt(a.id, actor, { ...receipt, documentId: "payment" });
        assert.deepEqual(
          (full.payload as any).splitTenders.map((t: any) => t.amount),
          [3000, 7000],
        );
        const after = await report();
        assert.equal(after.summary.cash_sales, before.summary.cash_sales + 30);
        assert.equal(after.summary.bank_sales, before.summary.bank_sales + 70);
        assert.equal(after.summary.revenue, before.summary.revenue + 100);
        assert.equal(
          after.cashiers.reduce((n, r) => n + r.gross, 0).toFixed(2),
          after.summary.revenue.toFixed(2),
        );
        const refund = {
          action: "REFUND",
          requestId: randomUUID(),
          tenderId: share.id,
          amount: 12.5,
          expectedRemaining: 30,
          reason: "Return",
          returned: true,
        };
        assert.equal((await api(a.id, refund, waiter, "/split/return")).status, 403);
        assert.equal((await api(b.id, refund, admin, "/split/return")).status, 200);
        assert.equal((await api(a.id, refund, admin, "/split/return")).status, 409);
        assert.equal(
          (await api(a.id, { ...refund, requestId: randomUUID() }, admin, "/split/return")).status,
          409,
        );
        const refundedReport = await report();
        assert.equal(refundedReport.summary.refunds, after.summary.refunds + 12.5);
        assert.equal(refundedReport.profitability.history.summary.unallocatedRefunds,
          after.profitability.history.summary.unallocatedRefunds + 12.5);
        assert.equal(
          (await receiptHistory(b.id, true)).documents.find((d) => d.id === share.id)?.refundable,
          1750,
        );
        const movements = await prisma.cashMovement.findMany({
          where: { shiftId: shift.id },
          orderBy: { position: "asc" },
        });
        assert.deepEqual(
          movements.map((r) => [r.kind, Number(r.amount)]),
          [
            ["CASH", 30],
            ["PROMPTPAY", 70],
            ["CASH_REFUND", 12.5],
          ],
        );
      },
    );
    await t.test("equal shares allocate satang once and can resume after a reload", async () => {
      const o = await create(100);
      for (const amount of [33.34, 33.33, 33.33]) {
        const review = await getOrderGroupPaymentReview(o.id);
        const body = request(review, amount, { mode: "EQUAL", people: 3 });
        assert.equal(
          (await api(o.id, { ...body, amount: amount === 33.34 ? 33.33 : 33.32 })).status,
          400,
        );
        const paid = await api(o.id, body);
        assert.equal(paid.status, 200, paid.message);
      }
      assert.equal((await getOrderGroupPaymentReview(o.id)).orders.length, 0);
    });
    await t.test("a returned share restores the bill and item claims cannot overlap", async () => {
      const a = await create(35),
        b = await create(45);
      const pick = (o: typeof a) => ({ mode: "ITEMS", itemIds: [o.items[0]!.id] });
      const first = await api(a.id, request(await getOrderGroupPaymentReview(a.id), 35, pick(a)));
      const r = first.data.review;
      assert.equal((await api(a.id, request(r, 35, pick(a)))).status, 409);
      const undo = {
        requestId: randomUUID(),
        tenderId: r.split.tenders[0].id,
        action: "VOID",
        amount: 35,
        expectedRemaining: 35,
        reason: "Changed payer",
        returned: true,
      };
      const undone = await api(b.id, undo, admin, "/split/return");
      assert.equal(undone.status, 200, undone.message);
      assert.equal(undone.data.review.split, undefined);
      const next = await api(a.id, request(undone.data.review, 45, pick(b)));
      const finished = await api(a.id, request(next.data.review, 35, pick(a)));
      assert.equal(finished.data.payment.totalAmount, 80);
    });
    await t.test(
      "item shares use discounted lines and keep delivery on the final share",
      async () => {
        const order = await prisma.order.create({
          data: {
            orderNumber: randomUUID(),
            orderType: "DELIVERY",
            grandTotal: 55,
            deliveryFee: 7,
            subtotal: 48,
            discountAmount: 2,
            items: {
              create: [
                { quantity: 1, unitPrice: 20, discountAmount: 2, lineTotal: 18 },
                { quantity: 1, unitPrice: 30, lineTotal: 30 },
              ],
            },
          },
          include: { items: true },
        });
        try {
          const pick = (price: number) => ({
            mode: "ITEMS",
            itemIds: [order.items.find((i) => i.unitPrice.equals(price))!.id],
          });
          const r = await getOrderGroupPaymentReview(order.id);
          assert.equal((await api(order.id, request(r, 20, pick(20)))).status, 409);
          const first = await api(order.id, request(r, 18, pick(20)));
          assert.equal(first.data.review.split.remaining, 37);
          assert.equal((await api(order.id, request(first.data.review, 30, pick(30)))).status, 409);
          assert.equal(
            (await api(order.id, request(first.data.review, 37, pick(30)))).data.payment
              .totalAmount,
            55,
          );
        } finally {
          await prisma.order.delete({ where: { id: order.id } });
        }
      },
    );
  } finally {
    await server.close();
    await prisma.cashMovement.deleteMany({ where: { shiftId: shift.id } });
    await prisma.cashShift.delete({ where: { id: shift.id } });
    await prisma.auditEvent.deleteMany({ where: { actorId: actor } });
    await prisma.order.deleteMany({ where: { tableId: table.id } });
    await prisma.table.delete({ where: { id: table.id } });
    await prisma.$disconnect();
  }
});
