import assert from "node:assert/strict";
import test, { before, beforeEach, after } from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma";
import { signToken } from "../../src/utils/jwt";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";
import {
  claimPrintJobs,
  listAvailablePrintJobs,
  getIncompletePrintJobs,
} from "../../src/services/printJob.service";
import { env } from "../../src/config/env";

let server: TestServer;
let original: any;
let categoryId: string;
let menuItemId: string;
let tableId: string;
let modifierId: string;
let addonId: string;
const orderIds: string[] = [];
const actor = randomUUID();
const admin = signToken({ sub: actor, role: "ADMIN" });
const waiter = signToken({ sub: randomUUID(), role: "WAITER" });
const request = async (
  path: string,
  body?: unknown,
  token: string | null = admin,
  method?: string,
) => {
  const response = await fetch(`${server.baseUrl}/api/v1${path}`, {
    method: method ?? (body === undefined ? "GET" : "PATCH"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: (await response.json()) as any,
    headers: response.headers,
  };
};
const settings = async () => (await request("/kitchen/settings")).body.data;
const mode = async (value: "PRINT" | "SCREEN", transferPending = false) =>
  request("/kitchen/settings", {
    mode: value,
    version: (await settings()).version,
    transferPending,
  });
const board = async () => (await request("/kitchen/board")).body.data;
const order = async (
  type: "DINE_IN" | "TAKEAWAY" | "DELIVERY" = "TAKEAWAY",
  key?: string,
  secondLine = false,
) => {
  const payload = {
    orderType: type,
    customerName: "Fictional guest",
    tableId: type === "DINE_IN" ? tableId : null,
    deliveryAddress: type === "DELIVERY" ? "Private fictional address" : null,
    orderNote: "No peanuts",
    items: [
      {
        menuItemId,
        quantity: 2,
        addOnIds: [addonId],
        modifierOptionIds: [modifierId],
        customerNote: "Less spicy",
      },
    ],
  };
  if (secondLine)
    payload.items.push({ ...payload.items[0]!, quantity: 1, customerNote: "Separate portion" });
  const response = await fetch(`${server.baseUrl}/api/v1/orders/manual`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${waiter}`,
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as any;
  assert.ok([200, 201].includes(response.status), JSON.stringify(body));
  if (!orderIds.includes(body.data.id)) orderIds.push(body.data.id);
  return body.data;
};
const ticketFor = async (id: string) =>
  (await board()).active.find((ticket: any) => ticket.orderId === id);
const act = (ticket: any, action: string) =>
  request(`/kitchen/tickets/${ticket.id}`, { version: ticket.version, action }, waiter);

before(async () => {
  assertSafeTestDatabase();
  original = await prisma.shopSettings.findUnique({ where: { id: "shop" } });
  const category = await prisma.category.create({
    data: { nameEn: "Kitchen Test", nameMy: "Kitchen Test", nameTh: "Kitchen Test" },
  });
  categoryId = category.id;
  const menu = await prisma.menuItem.create({
    data: {
      categoryId,
      nameEn: "Test noodles",
      nameMy: "စမ်းသပ်",
      nameTh: "ทดสอบ",
      price: 50,
      hasStockTracking: true,
      stock: 1000,
      allowAddOns: true,
      allowModifiers: true,
    },
  });
  menuItemId = menu.id;
  const addon = await prisma.addOn.create({
    data: {
      nameEn: "Extra greens",
      nameMy: "Greens",
      nameTh: "Greens",
      price: 5,
      menuItems: { create: { menuItemId } },
    },
  });
  addonId = addon.id;
  const group = await prisma.modifierGroup.create({
    data: {
      nameEn: "Heat",
      nameMy: "Heat",
      nameTh: "Heat",
      menuItems: { create: { menuItemId } },
      options: { create: { nameEn: "Mild", nameMy: "Mild", nameTh: "Mild" } },
    },
    include: { options: true },
  });
  modifierId = group.options[0]!.id;
  const table = await prisma.table.create({
    data: { name: "Fictional kitchen table", availabilityMode: "MANUAL_OPEN" },
  });
  tableId = table.id;
  server = await startTestServer();
});
beforeEach(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  orderIds.length = 0;
  await prisma.shopSettings.upsert({
    where: { id: "shop" },
    create: { id: "shop" },
    update: { kitchenMode: "PRINT", kitchenModeVersion: 0 },
  });
});
after(async () => {
  await prisma.orderIdempotencyKey.deleteMany({ where: { key: { startsWith: "kitchen-test-" } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.menuItemModifierGroup.deleteMany({ where: { menuItemId } });
  const option = await prisma.modifierOption.findUnique({ where: { id: modifierId } });
  if (option) {
    await prisma.modifierOption.deleteMany({ where: { modifierGroupId: option.modifierGroupId } });
    await prisma.modifierGroup.delete({ where: { id: option.modifierGroupId } });
  }
  await prisma.menuItemAddOn.deleteMany({ where: { menuItemId } });
  await prisma.addOn.delete({ where: { id: addonId } });
  await prisma.menuItem.delete({ where: { id: menuItemId } });
  await prisma.category.delete({ where: { id: categoryId } });
  await prisma.table.delete({ where: { id: tableId } });
  await prisma.shopSettings.deleteMany({ where: { id: "shop" } });
  if (original) await prisma.shopSettings.create({ data: original });
  await server?.close();
  await prisma.$disconnect();
});

test("kitchen requires staff authentication, mode changes require admin, and input is validated", async () => {
  assert.equal((await request("/kitchen/board", undefined, null)).status, 401);
  assert.equal(
    (await request("/kitchen/settings", { mode: "SCREEN", version: 0 }, waiter)).status,
    403,
  );
  assert.equal((await request("/kitchen/settings", { mode: "BOTH", version: 0 })).status, 400);
  assert.equal(
    (await request("/kitchen/tickets/not-a-uuid", { version: 0, action: "READY" })).status,
    400,
  );
  const response = await request("/kitchen/board", undefined, waiter);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await settings()).mode, "PRINT");
});

test("paper mode preserves automatic kitchen jobs and transfers unattempted jobs only after confirmation", async () => {
  const created = await order();
  assert.equal(
    await prisma.printJob.count({
      where: { orderId: created.id, printType: "KITCHEN", status: "QUEUED" },
    }),
    1,
  );
  assert.equal(await prisma.kitchenTicket.count({ where: { orderId: created.id } }), 0);
  assert.equal((await mode("SCREEN")).status, 409);
  assert.equal((await mode("SCREEN", true)).status, 200);
  assert.ok(await ticketFor(created.id));
  assert.equal(
    await prisma.printJob.count({ where: { orderId: created.id, status: "CANCELLED" } }),
    1,
  );
  assert.equal(
    (await claimPrintJobs({ androidDeviceId: "kitchen-test" })).some(
      (job) => job.orderId === created.id,
    ),
    false,
  );
});

test("mode switch refuses dispatched or attempted prints without changing mode or cancelling jobs", async () => {
  const created = await order();
  const job = await prisma.printJob.findFirstOrThrow({ where: { orderId: created.id } });
  for (const change of [
    { status: "DISPATCHED" as const },
    { status: "FAILED" as const, attemptCount: 1 },
  ]) {
    await prisma.printJob.update({ where: { id: job.id }, data: change });
    assert.equal((await mode("SCREEN", true)).status, 409);
    assert.equal((await settings()).mode, "PRINT");
    assert.equal(await prisma.kitchenTicket.count({ where: { orderId: created.id } }), 0);
  }
});

test("all restaurant modes create durable screen tickets, snapshot customizations, and omit private/payment data", async () => {
  assert.equal((await mode("SCREEN")).status, 200);
  for (const type of ["DINE_IN", "TAKEAWAY", "DELIVERY"] as const) {
    const created = await order(type);
    const ticket = await ticketFor(created.id);
    assert.equal(ticket.status, "NEW");
    assert.equal(ticket.snapshot.orderType, type);
    assert.equal(ticket.snapshot.items[0].quantity, 2);
    assert.equal(ticket.snapshot.items[0].addOns[0].nameEn, "Extra greens");
    assert.equal(ticket.snapshot.items[0].modifiers[0].nameEn, "Mild");
    assert.equal(ticket.snapshot.items[0].note, "Less spicy");
    assert.equal(ticket.snapshot.orderNote, "No peanuts");
    assert.equal("deliveryAddress" in ticket.snapshot, false);
    assert.equal("paymentStatus" in ticket.snapshot, false);
    assert.equal(await prisma.printJob.count({ where: { orderId: created.id } }), 0);
  }
});

test("retried order intents and simultaneous ticket actions produce one ticket and one accepted revision", async () => {
  await mode("SCREEN");
  const key = `kitchen-test-${randomUUID()}`;
  const first = await order("TAKEAWAY", key);
  const replay = await order("TAKEAWAY", key);
  assert.equal(first.id, replay.id);
  assert.equal(await prisma.kitchenTicket.count({ where: { orderId: first.id } }), 1);
  const ticket = await ticketFor(first.id);
  assert.equal((await act(ticket, "SERVED")).status, 409);
  const results = await Promise.all([act(ticket, "PREPARING"), act(ticket, "PREPARING")]);
  assert.deepEqual(results.map((value) => value.status).sort(), [200, 409]);
  assert.equal(await prisma.kitchenTicketEvent.count({ where: { ticketId: ticket.id } }), 2);
  assert.equal((await act(ticket, "READY")).status, 409);
});

test("kitchen progress, undo and handover preserve payment, fulfilment and stock; active tickets block switching", async () => {
  await mode("SCREEN");
  const created = await order();
  const beforeStock = await prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } });
  assert.equal((await mode("PRINT")).status, 409);
  for (const action of ["PREPARING", "READY", "PREPARING", "READY", "SERVED"] as const)
    assert.equal((await act(await ticketFor(created.id), action)).status, 200);
  const done = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
  assert.equal(done.status, "OPEN");
  assert.equal(done.paymentStatus, "UNPAID");
  assert.equal(
    (await prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } })).stock,
    beforeStock.stock,
  );
  const recent = (await board()).recent.find((ticket: any) => ticket.orderId === created.id);
  assert.equal((await act(recent, "READY")).status, 200);
  assert.equal((await act(await ticketFor(created.id), "SERVED")).status, 200);
  assert.equal((await mode("PRINT")).status, 200);
  assert.equal((await act(recent, "READY")).status, 409);
});

test("additional items get separate tickets and non-kitchen manual charges stay out of the board", async () => {
  await mode("SCREEN");
  const created = await order();
  await act(await ticketFor(created.id), "PREPARING");
  assert.equal(
    (
      await request(
        `/orders/${created.id}/items`,
        { type: "MENU_ITEM", menuItemId, quantity: 1 },
        waiter,
        "POST",
      )
    ).status,
    201,
  );
  assert.equal(
    (
      await request(
        `/orders/${created.id}/items`,
        { type: "CUSTOM", name: "Non-kitchen charge", quantity: 1, unitPrice: 5 },
        waiter,
        "POST",
      )
    ).status,
    201,
  );
  assert.equal(
    (
      await request(
        `/orders/${created.id}/items`,
        { type: "CUSTOM", name: "Kitchen extra", quantity: 1, unitPrice: 5, printToKitchen: true },
        waiter,
        "POST",
      )
    ).status,
    201,
  );
  const tickets = (await board()).active.filter((ticket: any) => ticket.orderId === created.id);
  assert.equal(tickets.length, 3);
  assert.equal(tickets.filter((ticket: any) => ticket.snapshot.isAdditional).length, 2);
  assert.equal(tickets.filter((ticket: any) => ticket.status === "PREPARING").length, 1);
  assert.equal(
    new Set(tickets.flatMap((ticket: any) => ticket.snapshot.items.map((item: any) => item.id)))
      .size,
    3,
  );
  assert.equal(await prisma.printJob.count({ where: { orderId: created.id } }), 0);
});

test("item cancellation invalidates stale actions, requires acknowledgement, and whole cancellation remains visible", async () => {
  await mode("SCREEN");
  const created = await order();
  await request(
    `/orders/${created.id}/items`,
    { type: "MENU_ITEM", menuItemId, quantity: 1 },
    waiter,
    "POST",
  );
  const ticket = await ticketFor(created.id);
  assert.equal(
    (
      await request(
        `/orders/${created.id}/items/cancel`,
        { orderItemIds: [created.items[0].id] },
        waiter,
      )
    ).status,
    200,
  );
  const cancelled = (await board()).active.find((value: any) => value.id === ticket.id);
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelled.cancellationPending, true);
  assert.equal((await act(ticket, "PREPARING")).status, 409);
  assert.equal((await act(cancelled, "ACKNOWLEDGE")).status, 200);
  assert.equal((await request(`/orders/${created.id}/cancel`, {}, waiter)).status, 200);
  const remaining = (await board()).active.filter((value: any) => value.orderId === created.id);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].cancellationPending, true);
  assert.equal((await act(remaining[0], "ACKNOWLEDGE")).status, 200);
  assert.equal(
    (await board()).active.filter((value: any) => value.orderId === created.id).length,
    0,
  );
});

test("screen mode blocks automatic printer dispatch while receipts and deliberate kitchen fallback remain available", async () => {
  await mode("SCREEN");
  const created = await order();
  const base = {
    orderId: created.id,
    printerId: env.KITCHEN_PRINTER_ID,
    branchId: env.PRINT_BRANCH_ID,
    status: "QUEUED" as const,
  };
  for (const [name, printType, payload] of [
    ["automatic", "KITCHEN", {}],
    ["fallback", "KITCHEN", { isReprint: true }],
    ["receipt", "RECEIPT", {}],
  ] as const) {
    await prisma.printJob.create({
      data: { ...base, printType, payload, idempotencyKey: `kitchen-test-${name}-${randomUUID()}` },
    });
  }
  const legacy = await listAvailablePrintJobs({ androidDeviceId: "kitchen-test", limit: 50 });
  assert.equal(legacy.filter((job) => job.orderId === created.id).length, 2);
  const automatic = await prisma.printJob.findFirstOrThrow({
    where: { orderId: created.id, payload: { equals: {} }, printType: "KITCHEN" },
  });
  assert.equal(automatic.status, "QUEUED");
  assert.equal(
    (await getIncompletePrintJobs({})).some((job) => job.id === automatic.id),
    false,
  );
  assert.equal(
    (await claimPrintJobs({ androidDeviceId: "kitchen-test", limit: 10 })).some(
      (job) => job.id === automatic.id,
    ),
    false,
  );
});

test("mode and print claim race produces either a screen ticket or a printer claim, never both", async () => {
  const created = await order();
  const [switched, claimed] = await Promise.all([
    mode("SCREEN", true),
    claimPrintJobs({ androidDeviceId: "kitchen-race", limit: 10 }),
  ]);
  const hasTicket = await prisma.kitchenTicket.count({ where: { orderId: created.id } });
  const hasClaim = claimed.some((job) => job.orderId === created.id);
  assert.equal(Number(Boolean(hasTicket)) + Number(hasClaim), 1);
  assert.equal(switched.status, hasClaim ? 409 : 200);
});

test("partial cancellation preserves preparation on remaining lines and does not repeat acknowledged alerts", async () => {
  await mode("SCREEN");
  const created = await order("TAKEAWAY", undefined, true);
  await act(await ticketFor(created.id), "PREPARING");
  await request(
    `/orders/${created.id}/items/cancel`,
    { orderItemIds: [created.items[0].id] },
    waiter,
  );
  const changed = await ticketFor(created.id);
  assert.equal(changed.status, "PREPARING");
  assert.equal(changed.snapshot.cancelledIds.length, 1);
  assert.equal((await act(changed, "READY")).status, 409);
  assert.equal((await act(changed, "ACKNOWLEDGE")).status, 200);
  const acknowledged = await ticketFor(created.id);
  await request(
    `/orders/${created.id}/items/cancel`,
    { orderItemIds: [created.items[0].id] },
    waiter,
  );
  assert.equal((await ticketFor(created.id)).version, acknowledged.version);
  assert.equal((await act(acknowledged, "READY")).status, 200);
});

test("paying before preparation does not remove the ticket and handover never rewrites payment", async () => {
  await mode("SCREEN");
  const created = await order();
  const paid = await request(
    "/payments/confirm",
    {
      orderIds: [created.id],
      expectedTotal: Number(created.grandTotal),
      paymentMethod: "CASH",
      receivedAmount: Number(created.grandTotal),
    },
    waiter,
  );
  assert.equal(paid.status, 200);
  const before = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
  assert.equal(before.paymentStatus, "PAID");
  for (const action of ["PREPARING", "READY", "SERVED"] as const)
    assert.equal((await act(await ticketFor(created.id), action)).status, 200);
  const after = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
  assert.equal(after.paymentStatus, "PAID");
  assert.equal(after.paidAt?.toISOString(), before.paidAt?.toISOString());
  assert.equal(after.status, before.status);
});

test("settled bills reject both cancellation routes and edits without stock or ticket changes", async () => {
  await mode("SCREEN");
  const created = await order("DELIVERY");
  const ticket = await ticketFor(created.id);
  const stock = () =>
    prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } }).then((item) => item.stock);
  const before = await stock();
  const paid = await request("/payments/confirm", {
    orderIds: [created.id],
    paymentMethod: "PROMPTPAY",
    paymentNote: "private note",
  });
  assert.equal(paid.status, 200);
  const audit = await prisma.auditEvent.findMany({ where: { entityId: paid.body.data.paymentId } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0]?.actorId, actor);
  assert(!JSON.stringify(audit).includes("private note"));
  for (const [path, body, method] of [
    ["cancel", {}, "PATCH"],
    ["status", { status: "CANCELLED" }, "PATCH"],
    ["items/cancel", { orderItemIds: [created.items[0].id] }, "PATCH"],
    ["delivery-fee", { deliveryFee: 14.75 }, "PATCH"],
    ["items", { type: "CUSTOM", name: "Extra", quantity: 1, unitPrice: 2 }, "POST"],
  ] as const) {
    const result = await request(`/orders/${created.id}/${path}`, body, waiter, method);
    assert.equal(result.status, 409, JSON.stringify(result.body));
    assert.equal(result.body.code, "ORDER_SETTLED");
  }
  assert.equal(await stock(), before);
  assert.deepEqual(await ticketFor(created.id), ticket);
  const saved = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
  assert.equal(saved.status, "OPEN");
  assert.equal(saved.paymentStatus, "PAID");
  assert.equal(saved.paymentId, paid.body.data.paymentId);
  assert.equal(
    await prisma.auditEvent.count({ where: { entityId: created.id, action: "CANCELLED" } }),
    0,
  );
});

test("racing cancellation, charge or delivery fee against checkout commits only one side", async () => {
  for (const [path, body, method] of [
    ["cancel", {}, "PATCH"],
    ["items", { type: "CUSTOM", name: "Extra", quantity: 1, unitPrice: 0.35 }, "POST"],
    ["delivery-fee", { deliveryFee: 43.21 }, "PATCH"],
  ] as const) {
    const created = await order("DELIVERY");
    const [paid, edited] = await Promise.all([
      request("/payments/confirm", {
        orderIds: [created.id],
        expectedTotal: Number(created.grandTotal),
        paymentMethod: "PROMPTPAY",
      }),
      request(`/orders/${created.id}/${path}`, body, admin, method),
    ]);
    const saved = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
    if (paid.status === 200) {
      assert.equal(edited.status, 409);
      assert.equal(saved.paymentStatus, "PAID");
      assert.equal(saved.status, "OPEN");
      assert.equal(Number(saved.grandTotal), Number(created.grandTotal));
    } else {
      assert.equal(paid.status, 409);
      assert.equal(edited.status, method === "POST" ? 201 : 200);
      assert.equal(saved.paymentStatus, "UNPAID");
      assert.equal(saved.paymentId, null);
      assert(
        path === "cancel"
          ? saved.status === "CANCELLED"
          : Number(saved.grandTotal) !== Number(created.grandTotal),
      );
    }
  }
});

test("cancel retries restore tracked stock once and terminal cancellations cannot reopen", async () => {
  const created = await order();
  const originalStock = (await prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } }))
    .stock!;
  const responses = await Promise.all([
    request(`/orders/${created.id}/cancel`, {}),
    request(`/orders/${created.id}/status`, { status: "CANCELLED" }),
  ]);
  assert.deepEqual(
    responses.map((r) => r.status),
    [200, 200],
  );
  assert.equal((await request(`/orders/${created.id}/status`, { status: "OPEN" })).status, 409);
  assert.equal(
    (await prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } })).stock,
    originalStock + 2,
  );
  assert.equal(
    await prisma.auditEvent.count({ where: { entityId: created.id, action: "CANCELLED" } }),
    1,
  );
});

test("receipt ignores mixed client data and reconstructs the complete payment with sold names", async () => {
  const first = await order("DINE_IN");
  const second = await order("DINE_IN");
  const ids = [first.id, second.id];
  const cash = await request("/payments/confirm", {
    orderIds: ids,
    paymentMethod: "CASH",
    receivedAmount: 500,
  });
  assert.equal(cash.status, 200);
  const other = await order("DINE_IN");
  const bank = await request("/payments/confirm", {
    orderIds: [other.id],
    paymentMethod: "PROMPTPAY",
  });
  assert.equal(bank.status, 200);
  assert.notEqual(bank.body.data.paymentId, cash.body.data.paymentId);
  const original = await prisma.menuItem.findUniqueOrThrow({ where: { id: menuItemId } });
  try {
    await prisma.menuItem.update({ where: { id: menuItemId }, data: { nameEn: "Renamed" } });
    const result = await request(
      "/print-jobs",
      {
        orderId: first.id,
        printType: "RECEIPT",
        payload: {
          isReprint: true,
          orders: [other],
          paymentMethod: "PROMPTPAY",
          receivedAmount: 1,
        },
      },
      admin,
      "POST",
    );
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const receipt = result.body.data.payload;
    assert.deepEqual(receipt.orders.map((o: any) => o.id).sort(), ids.sort());
    assert.equal(receipt.orders[0].items[0].menuItem.nameEn, original.nameEn);
    assert.equal(receipt.paymentMethod, "CASH");
    assert.equal(receipt.receivedAmount, 500);
    assert.equal(receipt.paymentId, cash.body.data.paymentId);
    const path = "/print-jobs/receipts/" + ids[1];
    const history = async () => (await request(path, undefined, waiter)).body.data.documents[0];
    const job = result.body.data;
    assert.equal((await request(path, undefined, "")).status, 401);
    assert.equal((await history()).activeJobId, job.id);
    assert.equal((await history()).history[0].payload, undefined);
    const copy = {
      documentId: "payment",
      previousJobId: job.id,
      paperSize: "58mm",
      receiptLanguage: "EN",
      confirmed: true,
    };
    assert.equal((await request(path, copy, waiter, "POST")).status, 409);
    const ack = (status: string) =>
      request(
        "/print-jobs/" + job.id + "/ack",
        {
          printerId: job.printerId,
          androidDeviceId: "test-cashier",
          status,
          retryable: false,
        },
        waiter,
      );
    assert.equal((await ack("CANCELLED")).status, 409);
    assert.equal((await ack("PRINTING")).status, 200);
    assert.equal((await ack("FAILED")).status, 200);
    const [a, b] = await Promise.all([
      request(path, copy, waiter, "POST"),
      request("/print-jobs/receipts/" + ids[0], copy, admin, "POST"),
    ]);
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal(a.body.data.id, b.body.data.id);
    assert.equal((await history()).history.length, 2);
    assert.equal((await history()).history[0].isReprint, true);
    assert.equal((await history()).history[1].status, "FAILED");
    assert.equal(
      (await request(path, { ...copy, previousJobId: randomUUID() }, admin, "POST")).status,
      409,
    );
    assert.equal((await request(path, { ...copy, amount: 9999 }, admin, "POST")).status, 400);
    assert.equal(
      (
        await request(
          "/print-jobs",
          { orderId: first.id, printType: "RECEIPT", payload: { refundReceipt: { amount: 1 } } },
          admin,
          "POST",
        )
      ).status,
      400,
    );
    assert.equal((await request(path, copy, admin, "POST")).body.data.id, a.body.data.id);
    const stalled = a.body.data.id;
    const close = (token: string) =>
      request(path + "/close-stalled", { jobId: stalled, printerChecked: true }, token, "POST");
    const start = () =>
      request(
        "/print-jobs/" + stalled + "/ack",
        { printerId: job.printerId, androidDeviceId: "test-cashier", status: "PRINTING" },
        waiter,
      );
    assert.equal((await start()).status, 200);
    assert.equal((await close(admin)).status, 409);
    await prisma.printJob.update({
      where: { id: stalled },
      data: { leaseExpiresAt: new Date(Date.now() - 10000) },
    });
    assert.equal((await history()).canClose, false);
    assert.equal((await request(path, undefined, admin)).body.data.documents[0].canClose, true);
    assert.equal((await close(waiter)).status, 403);
    assert.equal((await close(admin)).status, 200);
    assert.equal((await close(admin)).status, 409);
    assert.equal((await start()).status, 410);
    const closed = await history();
    assert.equal(closed.history.length, 2);
    assert.equal(closed.history[0].errorCode, "DELIVERY_UNCERTAIN");
    assert.equal(closed.activeJobId, null);
  } finally {
    await prisma.menuItem.update({ where: { id: menuItemId }, data: { nameEn: original.nameEn } });
  }
});
