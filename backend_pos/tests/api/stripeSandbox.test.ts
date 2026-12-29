import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readDeployment } from "../../src/config/deployment";

const secret = "whsec_" + randomBytes(24).toString("hex");
const config = {
  ...process.env,
  STRIPE_SANDBOX_ENABLED: "true",
  STRIPE_SANDBOX_PROMPTPAY: "true",
  STRIPE_SANDBOX_SECRET_KEY: "sk_test_" + randomBytes(24).toString("hex"),
  STRIPE_SANDBOX_WEBHOOK_SECRET: secret,
};
test("sandbox refuses live credentials and non-demo deployment", () => {
  assert.throws(
    () => readDeployment({ ...config, STRIPE_SANDBOX_SECRET_KEY: "sk_live_invalid" }),
    /STRIPE_SANDBOX_SECRET_KEY/,
  );
  assert.throws(
    () =>
      readDeployment({ ...config, DATABASE_URL: "postgresql://a:b@127.0.0.1:55433/another_test" }),
    /STRIPE_SANDBOX_ENABLED/,
  );
  assert.throws(
    () =>
      readDeployment({
        ...config,
        NODE_ENV: "production",
        JWT_SECRET: randomBytes(32).toString("hex"),
        DEPLOYMENT_ID: "prod",
        PUBLIC_BASE_URL: "https://pos.example.org",
        CORS_ORIGIN: "https://pos.example.org",
        QR_BASE_URL: "https://pos.example.org",
      }),
    /STRIPE_SANDBOX_ENABLED/,
  );
});
test("signed Checkout lifecycle, recovery and admin refunds", async (t) => {
  Object.assign(process.env, config);
  const { prisma } = require("../../src/config/prisma") as typeof import("../../src/config/prisma");
  const { assertSafeTestDatabase, createSecurityUser } = require("../helpers/testDatabase");
  assertSafeTestDatabase();
  const { stripeClient } = require("../../src/services/stripeCheckout.service");
  const { signToken } = require("../../src/utils/jwt");
  const client = stripeClient();
  const sessions = new Map<string, any>(),
    refunds = new Map<string, any>();
  let loseResponse = false;
  client.checkout.sessions.create = async (args: any, options: any) => {
    const id = "cs_test_" + args.metadata.paymentId;
    assert.equal(args.line_items[0].price_data.unit_amount, 12550);
    assert.equal(args.line_items[0].price_data.currency, "thb");
    assert.deepEqual(args.allowed_payment_method_types, ["card", "promptpay"]);
    assert.equal(options.idempotencyKey, "pos-checkout-" + args.metadata.paymentId);
    if (!sessions.has(id))
      sessions.set(id, {
        object: "checkout.session",
        id,
        mode: "payment",
        livemode: false,
        status: "open",
        url: "https://checkout.stripe.com/c/pay/" + id,
        payment_status: "unpaid",
        payment_intent: null,
        client_reference_id: args.client_reference_id,
        metadata: args.metadata,
        currency: "thb",
        amount_total: 12550,
      });
    if (loseResponse) {
      loseResponse = false;
      throw Error("Lost response");
    }
    return sessions.get(id);
  };
  client.checkout.sessions.retrieve = async (id: string) => structuredClone(sessions.get(id));
  client.checkout.sessions.expire = async (id: string) => {
    sessions.get(id).status = "expired";
  };
  client.refunds.create = async (args: any, opts: any) => {
    const id = "re_" + args.metadata.requestId;
    assert.equal(opts.idempotencyKey, "pos-refund-" + args.metadata.requestId);
    const r = {
      ...args,
      id,
      object: "refund",
      currency: "thb",
      charge: "ch_" + args.payment_intent,
      status: "pending",
    };
    refunds.set(id, r);
    return r;
  };
  client.refunds.retrieve = async (id: string) => refunds.get(id);
  const server = await require("../helpers/httpTestServer").startTestServer();
  const extraIds: string[] = [];
  const key = randomUUID();
  const admin = await createSecurityUser("ADMIN", key + "@stripe.test");
  const token = signToken({ sub: admin.id, role: "ADMIN" });
  const waiter = signToken({ sub: randomUUID(), role: "WAITER" });
  const order = await prisma.order.create({
    data: {
      orderNumber: randomUUID(),
      orderType: "TAKEAWAY",
      grandTotal: 135.5,
      subtotal: 135.5,
      items: {
        create: { manualName: "Demo lunch", quantity: 1, unitPrice: 135.5, lineTotal: 135.5 },
      },
      idempotencyKey: { create: { key, status: "COMPLETED", requestHash: "test" } },
    },
  });
  const base = server.baseUrl + "/api/v1/stripe";
  const customer = "/orders/" + order.id;
  const staff = "/admin/" + order.id;
  const api = async (path: string, body?: unknown, bearer = "", access = key) => {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        "x-order-key": access,
        ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json();
    return { status: res.status, ...data };
  };
  const review = (filter = "unresolved", search = order.orderNumber) =>
    api("/admin/review?" + new URLSearchParams({ filter, search }), undefined, token);
  const check = (attemptId: string, auth = token) => api(staff + "/check", { attemptId }, auth);
  const receipts = async (input?: object) => {
    const resp = await fetch(server.baseUrl + "/api/v1/print-jobs/receipts/" + order.id, {
      method: input ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      ...(input ? { body: JSON.stringify(input) } : {}),
    });
    return { status: resp.status, ...(await resp.json()) };
  };
  const receiptInput = (id: string) => ({
    documentId: id,
    previousJobId: null,
    confirmed: true,
    paperSize: "58mm",
    receiptLanguage: "EN",
  });
  const events: string[] = [];
  const webhook = async (
    type: string,
    object: any,
    id = "evt_" + randomUUID(),
    valid = true,
    live = false,
  ) => {
    events.push(id);
    const payload = JSON.stringify({ id, type, object: "event", livemode: live, data: { object } });
    const signature = client.webhooks.generateTestHeaderString({
      payload,
      secret: valid ? secret : "bad",
    });
    return (
      await fetch(base + "/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "stripe-signature": signature },
        body: payload,
      })
    ).status;
  };
  const start = () => api(customer + "/checkout", { expectedAmount: 12550 });
  const current = () => [...sessions.values()].at(-1);
  client.paymentIntents.retrieve = async (id: string) => {
    throw Error("Unexpected intent lookup " + id);
  };
  const makeIntent = (s: any) => ({
    object: "payment_intent",
    id: "pi_" + s.id,
    metadata: s.metadata,
    amount: 12550,
    currency: "thb",
    livemode: false,
    status: "requires_payment_method",
    last_payment_error: { decline_code: "insufficient_funds" },
  });
  const bill = server.baseUrl + "/api/v1/payments/" + order.id;
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const discount = (version: string) =>
    fetch(bill + "/discount", {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        version,
        itemId: null,
        adjustment: { kind: "CUSTOM", reason: "Lunch", rule: { kind: "FIXED", value: 10 } },
      }),
    });
  const customerId = randomUUID();
  let createdProgram = false;
  const loyaltyDeltas = async () =>
    (
      await prisma.loyaltyEntry.findMany({
        where: { customerId },
        orderBy: { id: "asc" },
        select: { points: true },
      })
    ).map((row) => row.points);
  try {
    await prisma.loyaltyProgram.create({
      data: {
        enabled: true,
        spendPerPoint: 10,
        tiers: [{ name: "Member", points: 0 }],
        rewards: [],
      },
    });
    createdProgram = true;
    await prisma.customerProfile.create({
      data: {
        id: customerId,
        name: "Sample member",
        membership: { create: {} },
        orders: { create: { orderId: order.id } },
      },
    });
    await t.test("Hosted Checkout uses the discounted total", async () => {
      const review = await (await fetch(bill + "/review", { headers })).json();
      assert.equal((await discount(review.data.discountVersion)).status, 200);
      const view = (await api(customer)).data;
      assert.equal(view.amount, 12550);
      assert.equal(view.discount, 1000);
      assert.equal((await api(customer + "/checkout", { expectedAmount: 13550 })).status, 409);
    });
    await t.test(
      "reject another tab, wrong amounts, checkout races and concurrent manual settlement",
      async () => {
        assert.equal((await api(customer, undefined, "", randomUUID())).status, 403);
        assert.equal((await api(customer + "/checkout", { expectedAmount: 125 })).status, 409);
        const [a, b] = await Promise.all([start(), start()]);
        assert.equal(a.status, 200);
        assert.equal(a.data.url, b.data.url);
        assert.equal(sessions.size, 1);
        const review = await fetch(server.baseUrl + "/api/v1/payments/" + order.id + "/review", {
          headers: { Authorization: "Bearer " + waiter },
        });
        const reviewed = await review.json();
        assert.equal((await discount(reviewed.data.discountVersion)).status, 409);
        assert.deepEqual(reviewed.data.orders[0].stripePayments, [
          { status: "OPEN", activeOrderId: order.id },
        ]);
        const cash = await fetch(server.baseUrl + "/api/v1/payments/confirm", {
          method: "PATCH",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({
            orderIds: [order.id],
            paymentMethod: "CASH",
            receivedAmount: 150,
          }),
        });
        assert.equal(cash.status, 409);
        await assert.rejects(
          require("../../src/services/order.service").cancelOrder(order.id),
          /Checkout is active/,
        );
      },
    );
    await t.test(
      "bad signature, live event, currency, amount and order mismatch cannot settle",
      async () => {
        const s = current(),
          type = "checkout.session.completed";
        assert.equal(await webhook(type, s, undefined, false), 400);
        assert.equal(await webhook(type, s, undefined, true, true), 400);
        for (const diff of [
          { currency: "usd" },
          { amount_total: 1 },
          { client_reference_id: randomUUID() },
        ])
          assert.equal(await webhook(type, { ...s, ...diff }), 500);
        assert.equal((await api(customer)).data.status, "OPEN");
      },
    );
    await t.test(
      "decline and insufficient funds keep one retryable session, cancellation expires it",
      async () => {
        const s = current();
        for (const decline_code of ["generic_decline", "insufficient_funds"]) {
          s.payment_intent = { ...makeIntent(s), last_payment_error: { decline_code } };
          assert.equal(await webhook("payment_intent.payment_failed", s.payment_intent), 200);
          assert.equal((await api(customer)).data.status, "FAILED");
          assert.equal((await start()).data.url, s.url);
        }
        assert.equal(sessions.size, 1);
        const cancel = await api(customer + "/sync", {
          attemptId: s.metadata.paymentId,
          cancel: true,
        });
        assert.equal(cancel.data.status, "CANCELLED");
        assert.equal(await webhook("checkout.session.expired", s), 200);
        assert.equal((await api(customer)).data.status, "CANCELLED");
      },
    );
    await t.test("payment review requires admin and rejects stale checkouts", async () => {
      assert.equal((await api("/admin/review")).status, 401);
      assert.equal((await api("/admin/review", undefined, waiter)).status, 403);
      assert.equal((await api("/admin/review?page=0", undefined, token)).status, 400);
      assert.equal((await review("invalid")).status, 400);
      const old = current();
      assert.equal((await check(old.metadata.paymentId, waiter)).status, 403);
      assert.equal((await check(old.metadata.paymentId)).status, 409);
      assert.deepEqual((await review()).data.rows, []);
      await start();
      const open = current();
      const list = (await review("unresolved", old.id)).data;
      assert.equal(list.rows.length, 1);
      assert.equal(list.rows[0].attemptId, open.metadata.paymentId);
      assert.equal(list.rows[0].active, true);
      assert.equal(list.rows[0].canCheck, true);
      assert.equal(list.rows[0].sessionId, undefined);
      assert.equal(list.rows[0].customerName, undefined);
      assert.equal((await check(old.metadata.paymentId)).status, 409);
      assert.equal((await check(open.metadata.paymentId)).data.active, true);
      assert.equal(open.status, "open");
    });
    await t.test(
      "expiration permits a fresh session, delayed failure releases pending payment",
      async () => {
        await start();
        const s = current();
        const previous = [...sessions.values()][0];
        const stale = await api(customer + "/sync", {
          attemptId: previous.metadata.paymentId,
          cancel: true,
        });
        assert.equal(stale.data.active, true);
        assert.equal(stale.data.attemptId, s.metadata.paymentId);
        assert.equal(s.status, "open");
        s.status = "expired";
        assert.equal(await webhook("checkout.session.expired", s), 200);
        assert.equal((await api(customer)).data.status, "EXPIRED");
        await start();
        const pending = current();
        pending.payment_intent = {
          ...makeIntent(pending),
          status: "processing",
          last_payment_error: null,
        };
        assert.equal(await webhook("payment_intent.processing", pending.payment_intent), 200);
        const processing = await api(customer + "/sync", {
          attemptId: pending.metadata.paymentId,
          cancel: true,
        });
        assert.equal(processing.data.status, "PENDING");
        assert.equal(processing.data.payable, false);
        assert.equal(pending.status, "open");
        assert.equal((await start()).data.url, null);
        pending.status = "complete";
        pending.payment_intent = {
          ...makeIntent(pending),
          status: "processing",
          last_payment_error: null,
        };
        assert.equal(await webhook("checkout.session.completed", pending), 200);
        assert.equal((await api(customer)).data.status, "PENDING");
        assert.equal((await start()).data.url, null);
        pending.payment_intent = makeIntent(pending);
        assert.equal(await webhook("checkout.session.async_payment_failed", pending), 200);
        assert.equal((await api(customer)).data.active, false);
      },
    );
    await t.test("a delayed payment notification cannot release a processing intent", async () => {
      await start();
      const s = current();
      s.status = "complete";
      s.payment_intent = { ...makeIntent(s), status: "processing", last_payment_error: null };
      assert.equal(await webhook("checkout.session.async_payment_failed", s), 200);
      assert.equal((await api(customer)).data.status, "PENDING");
      assert.equal((await api(customer)).data.active, true);
      s.payment_intent = makeIntent(s);
      assert.equal(await webhook("checkout.session.async_payment_failed", s), 200);
      assert.equal((await api(customer)).data.active, false);
    });
    await t.test(
      "duplicate and reordered events cause one settlement without changing fulfillment",
      async () => {
        await start();
        const s = current();
        s.status = "complete";
        s.payment_status = "paid";
        const pi = makeIntent(s);
        s.payment_intent = {
          ...pi,
          status: "succeeded",
          amount_received: 12550,
          latest_charge: {
            id: "ch_" + pi.id,
            created: Math.floor(Date.now() / 1000),
            payment_intent: pi.id,
            paid: true,
            livemode: false,
            currency: "thb",
            amount: 12550,
            payment_method_details: { type: "card" },
          },
        };
        const id = "evt_" + randomUUID();
        const send = () => webhook("checkout.session.completed", s, id);
        assert.deepEqual(await Promise.all([send(), send()]), [200, 200]);
        assert.equal(await webhook("payment_intent.succeeded", s.payment_intent), 200);
        assert.equal((await start()).status, 409);
        const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
        assert.equal(saved.paymentMethod, "CARD");
        assert.equal(saved.paymentStatus, "PAID");
        assert.equal(saved.status, "OPEN");
        assert.deepEqual(await loyaltyDeltas(), [12]);
        assert.equal(
          await prisma.auditEvent.count({
            where: { entityId: s.metadata.paymentId, action: "CONFIRMED" },
          }),
          1,
        );
        assert.equal((await api(customer)).data.attempts, undefined);
        assert.equal((await api(staff, undefined, waiter)).status, 403);
        assert.equal((await api(staff, undefined, token)).data.attempts[0].intentId, pi.id);
      },
    );
    await t.test(
      "partial and full refunds require admin, reserve balance and ignore duplicate delivery",
      async () => {
        for (const [amount, expectedRemaining] of [
          [2500, 12550],
          [10050, 10050],
        ] as const) {
          const body = { amount, expectedRemaining, requestId: randomUUID() };
          const refund = (auth = token) => api(staff + "/refunds", body, auth);
          assert.equal((await refund(waiter)).status, 403);
          assert.equal((await refund()).data.refundPending, true);
          assert.equal((await refund()).status, 200);
          assert.equal((await review()).data.rows[0].refundPending, true);
          assert.equal(
            (await api(staff + "/refunds", { ...body, requestId: randomUUID() }, token)).status,
            409,
          );
          const r = refunds.get("re_" + body.requestId);
          assert.equal((await receipts(receiptInput(body.requestId))).status, 409);
          r.status = "succeeded";
          assert.equal(await webhook("refund.updated", r), 200);
          assert.equal(await webhook("refund.created", r), 200);
          assert.deepEqual(await loyaltyDeltas(), amount === 2500 ? [12, -2] : [12, -2, -10]);
          assert.equal(
            (await api(customer)).data.status,
            amount === 2500 ? "PARTIALLY_REFUNDED" : "REFUNDED",
          );
        }
        assert.equal(refunds.size, 2);
        assert.equal((await api(customer)).data.refunded, 12550);
      },
    );
    await t.test("refund receipts require a confirmed return and a compatible worker", async () => {
      const documents = (await receipts()).data.documents;
      assert.equal(documents.length, 3);
      const doc = documents.find((row: any) => row.kind === "stripe" && row.amount === 2500);
      const receipt = await receipts(receiptInput(doc.id));
      assert.equal(receipt.status, 201);
      const job = await prisma.printJob.findUniqueOrThrow({ where: { id: receipt.data.id } });
      const {
        claimPrintJobs,
        getIncompletePrintJobs,
        listAvailablePrintJobs,
      } = require("../../src/services/printJob.service");
      const printerId = randomUUID();
      await prisma.printJob.update({ where: { id: job.id }, data: { printerId } });
      const params = { printerId, androidDeviceId: "demo-device" };
      assert.equal((await listAvailablePrintJobs(params)).length, 0);
      assert.equal((await getIncompletePrintJobs(params)).length, 0);
      assert.equal((await claimPrintJobs(params)).length, 0);
      const [claimed] = await claimPrintJobs({ ...params, refundReceipts: true });
      assert.equal(claimed.id, job.id);
      assert.equal(claimed.payload.refundReceipt.amount, 2500);
      assert.equal(claimed.payload.refundReceipt.currency, "THB");
      assert.equal(claimed.payload.refundReceipt.reference, doc.id);
      assert.equal(claimed.payload.orders, undefined);
      assert.equal(claimed.payload.paymentMethod, "CARD");
    });
    await t.test(
      "lost create response reuses the same session, PromptPay settles through server sync and reports once",
      async () => {
        const { shopDateLabel } = require("../../src/utils/shopCalendar");
        const { getReportInsights } = require("../../src/services/reportInsights.service");
        const day = shopDateLabel(new Date());
        const report = () => getReportInsights({ start: day, end: day });
        const before = await report();
        const otherKey = randomUUID();
        const other = await prisma.order.create({
          data: {
            orderNumber: randomUUID(),
            orderType: "TAKEAWAY",
            grandTotal: 125.5,
            subtotal: 125.5,
            items: {
              create: { manualName: "Demo lunch", quantity: 1, unitPrice: 125.5, lineTotal: 125.5 },
            },
            idempotencyKey: { create: { key: otherKey, status: "COMPLETED", requestHash: "test" } },
          },
        });
        extraIds.push(other.id);
        const path = "/orders/" + other.id;
        const pay = () => api(path + "/checkout", { expectedAmount: 12550 }, "", otherKey);
        loseResponse = true;
        assert.equal((await pay()).status, 503);
        const s = current();
        const recover = () =>
          api("/admin/" + other.id + "/check", { attemptId: s.metadata.paymentId }, token);
        assert.equal((await recover()).status, 409);
        assert.equal((await review("unresolved", other.orderNumber)).data.rows[0].canCheck, false);
        assert.equal((await pay()).data.url, s.url);
        s.status = "complete";
        s.payment_status = "paid";
        const pi = makeIntent(s);
        s.payment_intent = {
          ...pi,
          status: "succeeded",
          amount_received: 12549,
          latest_charge: {
            id: "ch_" + pi.id,
            created: Math.floor(Date.now() / 1000),
            payment_intent: pi.id,
            paid: true,
            livemode: false,
            currency: "thb",
            amount: 12550,
            payment_method_details: { type: "promptpay" },
          },
        };
        const sync = () =>
          api(path + "/sync", { attemptId: s.metadata.paymentId, cancel: false }, "", otherKey);
        assert.equal((await sync()).status, 409);
        s.payment_intent.amount_received = 12550;
        client.refunds.list = async function* ({ payment_intent }: { payment_intent: string }) {
          assert.equal(payment_intent, pi.id);
          yield* [];
        };
        assert.equal((await recover()).data.method, "PROMPTPAY");
        assert.equal((await sync()).data.method, "PROMPTPAY");
        assert.equal(await webhook("checkout.session.async_payment_succeeded", s), 200);
        const after = await report();
        assert.equal(Math.round((after.summary.revenue - before.summary.revenue) * 100), 12550);
        const online = after.cashiers.find((row: any) => row.name === "Stripe Sandbox");
        assert.equal(online.card, 125.5);
        assert.equal(online.promptPay, 125.5);
        assert.ok(after.summary.refunds >= 125.5);
      },
    );
    await t.test(
      "a returned refund restores the balance, and stale snapshots cannot resurrect it",
      async () => {
        for (const row of [...refunds.values()].reverse()) {
          const stale = structuredClone(row);
          row.status = "failed";
          assert.equal(await webhook("refund.failed", row), 200);
          assert.equal(await webhook("refund.updated", stale), 200);
          const v = (await api(customer)).data;
          assert.equal(v.refundFailed, true);
          assert.equal(v.payable, false);
          assert.equal(v.refundable, 12550 - v.refunded);
          assert.equal(v.status, row.amount === 10050 ? "PARTIALLY_REFUNDED" : "PAID");
        }
        assert.equal((await api(customer)).data.refunded, 0);
        const reversed = (await receipts()).data.documents.find((row: any) => row.reversed);
        assert.equal(reversed.history[0].status, "CANCELLED");
        assert.equal((await receipts(receiptInput(reversed.id))).status, 409);
      },
    );
    await t.test(
      "recover missed refund notifications atomically without requesting money",
      async () => {
        const paid = (await api(staff, undefined, token)).data.attempts[0];
        const reference = [...refunds.values()][0];
        const external = {
          ...reference,
          id: "re_" + randomUUID(),
          metadata: {},
          amount: 1000,
          status: "succeeded",
        };
        const rows = [external];
        client.refunds.create = () => {
          throw Error("Review must not create refunds");
        };
        client.refunds.list = async function* ({ payment_intent }: { payment_intent: string }) {
          assert.equal(payment_intent, paid.intentId);
          yield* rows;
        };
        assert.deepEqual((await review()).data.rows, []);
        assert.equal((await review("refunds", reference.id)).data.rows[0].refundFailed, true);
        rows.push({ ...external, id: "re_bad", metadata: { orderId: randomUUID() } });
        assert.equal((await check(paid.id)).status, 409);
        assert.equal((await api(customer)).data.refunded, 0);
        rows.pop();
        rows.push({ ...external, id: "re_other", charge: "ch_wrong" });
        assert.equal((await check(paid.id)).status, 409);
        rows.pop();
        const saved = (await check(paid.id)).data;
        assert.equal(saved.refunded, 1000);
        assert.equal(saved.refundable, 11550);
        assert.equal((await check(paid.id)).data.refunded, 1000);
        for (const search of [
          external.id,
          paid.chargeId,
          paid.intentId,
          paid.sessionId,
          order.orderNumber,
        ]) {
          const page = (await review("all", search)).data;
          assert.equal(page.hasMore, false);
          assert.equal(page.rows.length, 1);
          assert.equal(page.rows[0].status, "PARTIALLY_REFUNDED");
          assert.equal(page.rows[0].refunded, 1000);
        }
        external.status = "failed";
        rows.unshift({ ...external, id: "re_" + randomUUID(), status: "succeeded", amount: 12550 });
        assert.equal((await check(paid.id)).data.status, "REFUNDED");
        assert.equal((await check(paid.id)).data.refundable, 0);
        assert.equal((await api(customer)).data.payable, false);
      },
    );
    await t.test(
      "a verified Checkout settles only the remaining share and caps card refunds",
      async () => {
        const otherKey = randomUUID();
        const o = await prisma.order.create({
          data: {
            orderNumber: randomUUID(),
            orderType: "TAKEAWAY",
            grandTotal: 150.5,
            subtotal: 150.5,
            items: {
              create: { manualName: "Split demo", quantity: 1, unitPrice: 150.5, lineTotal: 150.5 },
            },
            idempotencyKey: { create: { key: otherKey, status: "COMPLETED", requestHash: "test" } },
          },
        });
        extraIds.push(o.id);
        const counter = server.baseUrl + "/api/v1/payments/" + o.id;
        const path = "/orders/" + o.id;
        const read = async () =>
          (await (await fetch(counter + "/review", { headers })).json()).data;
        const collect = async (r: any) =>
          fetch(counter + "/split", {
            method: "POST",
            headers,
            body: JSON.stringify({
              version: r.discountVersion,
              requestId: randomUUID(),
              previousId: r.split?.tenders[0]?.id ?? null,
              share: { mode: "CUSTOM" },
              tender: { method: "CASH", received: 25 },
              amount: 25,
            }),
          });
        assert.equal((await collect(await read())).status, 200);
        assert.equal((await api(path, undefined, "", otherKey)).data.amount, 12550);
        assert.equal(
          (await api(path + "/checkout", { expectedAmount: 15050 }, "", otherKey)).status,
          409,
        );
        assert.equal(
          (await api(path + "/checkout", { expectedAmount: 12550 }, "", otherKey)).status,
          200,
        );
        assert.equal((await collect(await read())).status, 409);
        const s = current(),
          pi = makeIntent(s);
        s.status = "complete";
        s.payment_status = "paid";
        s.payment_intent = {
          ...pi,
          status: "succeeded",
          amount_received: 12550,
          latest_charge: {
            id: "ch_" + pi.id,
            created: Math.floor(Date.now() / 1000),
            payment_intent: pi.id,
            paid: true,
            livemode: false,
            currency: "thb",
            amount: 12550,
            payment_method_details: { type: "card" },
          },
        };
        const event = "evt_" + randomUUID();
        for (let n = 0; n < 2; n++)
          assert.equal(await webhook("checkout.session.completed", s, event), 200);
        const view = (await api(path, undefined, "", otherKey)).data;
        assert.equal(view.refundable, 12550);
        assert.equal(view.method, "CARD");
        const saved = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
        assert.equal(saved.paymentMethod, "SPLIT");
        assert.equal(saved.paymentStatus, "PAID");
        assert.equal(await prisma.splitTender.count({ where: { orderId: o.id } }), 2);
      },
    );
  } finally {
    await server.close();
    const ids = [order.id, ...extraIds];
    await prisma.loyaltyEntry.deleteMany({ where: { customerId } });
    await prisma.loyaltySale.deleteMany({ where: { orderId: order.id } });
    await prisma.loyaltyMember.deleteMany({ where: { customerId } });
    await prisma.customerOrder.deleteMany({ where: { customerId } });
    await prisma.customerProfile.deleteMany({ where: { id: customerId } });
    if (createdProgram) await prisma.loyaltyProgram.delete({ where: { id: "shop" } });
    await prisma.stripeWebhookEvent.deleteMany({ where: { id: { in: events } } });
    await prisma.stripeRefund.deleteMany({ where: { payment: { orderId: { in: ids } } } });
    await prisma.auditEvent.deleteMany({
      where: { entityId: { in: [...sessions.values()].map((s) => s.metadata.paymentId) } },
    });
    await prisma.splitTender.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.stripePayment.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.orderIdempotencyKey.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.user.delete({ where: { id: admin.id } });
    await prisma.$disconnect();
  }
});
