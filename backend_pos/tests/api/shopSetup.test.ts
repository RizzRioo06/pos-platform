import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { DEFAULT_SHOP_PROFILE, WORKFLOW_SUGGESTIONS } from "../../src/config/shopDefaults";
import { readShopSetup } from "../../src/services/shopSetup.service";
import { shopWeekday } from "../../src/utils/shopCalendar";
import { signToken } from "../../src/utils/jwt";
import { startTestServer, type TestServer } from "../helpers/httpTestServer";
import { assertSafeTestDatabase } from "../helpers/testDatabase";

let server: TestServer;
const where = { id: DEFAULT_SHOP_PROFILE.id };
const now = new Date("2026-12-28T17:01:00Z");

before(async () => {
  assertSafeTestDatabase();
  server = await startTestServer();
});
after(async () => {
  await server?.close();
  await prisma.$disconnect();
});

async function scenario(run: (tx: Prisma.TransactionClient) => Promise<void>) {
  assertSafeTestDatabase();
  const rollback = new Error("Rollback fictional setup");
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await run(tx);
      throw rollback;
    }),
    (error) => error === rollback,
  );
}

test("setup snapshot is private to admins, uncached and read-only", async () => {
  const snapshot = () => prisma.shopSettings.findUnique({ where });
  const before = await snapshot();
  const get = (role?: "ADMIN" | "WAITER") =>
    fetch(server.baseUrl + "/api/v1/settings/setup", {
      headers: role ? { Authorization: "Bearer " + signToken({ sub: randomUUID(), role }) } : {},
    });
  assert.equal((await get()).status, 401);
  assert.equal((await get("WAITER")).status, 403);
  const response = await get("ADMIN");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { data } = (await response.json()) as { data: Awaited<ReturnType<typeof readShopSetup>> };
  assert.equal(typeof data.catalog.available, "number");
  assert.equal(typeof data.ordering.acceptCash, "boolean");
  assert.doesNotMatch(JSON.stringify(data), /wifi|taxId|password|previousOrdering|email|token/i);
  assert.deepEqual(await snapshot(), before);
});

test("an empty profile uses existing defaults, then follows all four saved workflows and custom choices", () =>
  scenario(async (tx) => {
    await tx.shopSettings.deleteMany({ where });
    const initial = await readShopSetup(tx, now);
    assert.equal(initial.usesDefaultName, true);
    assert.equal(initial.workflow, "restaurant");
    assert.equal(await tx.shopSettings.count({ where }), 0);
    await tx.shopSettings.create({
      data: {
        ...where,
        name: "Fictional shop",
        storefrontPreset: "SHOP",
        wifiPassword: "private-value",
        taxId: "private-value",
        acceptCash: false,
        acceptPromptPay: true,
        kitchenMode: "SCREEN",
        printReceiptByDefault: false,
        defaultDeliveryFee: 17.5,
      },
    });
    for (const [name, fields] of Object.entries(WORKFLOW_SUGGESTIONS)) {
      await tx.shopSettings.update({ where, data: fields });
      const result = await readShopSetup(tx, now);
      assert.equal(result.workflow, name);
      assert.equal(result.usesDefaultName, false);
      assert.equal(result.kitchen, fields.automaticKitchen ? "SCREEN" : null);
      assert.equal(Boolean(result.tables), fields.tableOrdering);
      assert.equal(result.ordering.acceptCash, false);
      assert.equal(result.ordering.defaultDeliveryFee, 17.5);
      assert.equal(result.ordering.printReceiptByDefault, false);
      assert.equal(result.validOrdering, true);
      assert(!JSON.stringify(result).includes("private-value"));
    }
    await tx.shopSettings.update({
      where,
      data: { defaultOrderType: "DELIVERY", automaticKitchen: false, tableOrdering: true },
    });
    assert.equal((await readShopSetup(tx, now)).workflow, null);
    await tx.shopSettings.update({
      where,
      data: { defaultOrderType: "DINE_IN", tableOrdering: false },
    });
    assert.equal((await readShopSetup(tx, now)).validOrdering, false);
  }));

test("table checks distinguish delivery codes, manual closures and overnight schedules", () =>
  scenario(async (tx) => {
    const data = { tableOrdering: true, opensAt: "21:00", closesAt: "03:00" };
    await tx.shopSettings.upsert({ where, create: { ...where, ...data }, update: data });
    const daytime = new Date("2026-12-29T06:00:00Z");
    const tables = async (date: Date) => (await readShopSetup(tx, date)).tables!;
    const night = await tables(now),
      day = await tables(daytime);
    await tx.table.createMany({
      data: [
        { name: randomUUID(), deliveryLink: true, availabilityMode: "MANUAL_OPEN" },
        { name: randomUUID(), availabilityMode: "MANUAL_CLOSED" },
        { name: randomUUID(), availabilityMode: "AUTO" },
      ],
    });
    const after = await tables(now);
    assert.equal(after.total, night.total + 2);
    assert.equal(after.openNow, night.openNow + 1);
    assert.equal(after.manualClosed, night.manualClosed + 1);
    assert.equal((await tables(daytime)).openNow, day.openNow);
  }));

test("disabled shortcuts still report outstanding work, without counting receipts or settled history", () =>
  scenario(async (tx) => {
    const rules = WORKFLOW_SUGGESTIONS.retail;
    await tx.shopSettings.upsert({ where, create: { ...where, ...rules }, update: rules });
    const read = async () => (await readShopSetup(tx, now)).handoff;
    const base = await read();
    const sale = { subtotal: 20, grandTotal: 20, createdAt: new Date("2026-01-01") };
    const { id: orderId } = await tx.order.create({
      data: { ...sale, orderNumber: randomUUID(), orderType: "DINE_IN" },
    });
    await tx.order.createMany({
      data: [
        { ...sale, orderNumber: randomUUID(), orderType: "TAKEAWAY" },
        { ...sale, orderNumber: randomUUID(), orderType: "DINE_IN", paymentStatus: "PAID" },
        { ...sale, orderNumber: randomUUID(), orderType: "DINE_IN", status: "CANCELLED" },
      ],
    });
    const ticket = () => ({ orderId, sourceKey: randomUUID(), snapshot: {} });
    await tx.kitchenTicket.createMany({
      data: [
        { ...ticket(), status: "READY" },
        { ...ticket(), status: "SERVED" },
        { ...ticket(), status: "CANCELLED", cancellationPending: true },
        { ...ticket(), status: "CANCELLED" },
      ],
    });
    const print = () => ({ orderId, printerId: "test", payload: {}, idempotencyKey: randomUUID() });
    await tx.printJob.createMany({
      data: [
        { ...print(), printType: "KITCHEN", status: "QUEUED" },
        { ...print(), printType: "KITCHEN", status: "PRINTING" },
        { ...print(), printType: "KITCHEN", status: "FAILED" },
        { ...print(), printType: "KITCHEN", status: "PRINTED" },
        { ...print(), printType: "KITCHEN", status: "CANCELLED" },
        { ...print(), printType: "RECEIPT", status: "QUEUED" },
      ],
    });
    const expected = {
      unpaidDineIn: base.unpaidDineIn + 1,
      kitchenTickets: base.kitchenTickets + 2,
      kitchenPrints: base.kitchenPrints + 3,
    };
    assert.deepEqual(await read(), expected);
    await tx.shopSettings.update({ where, data: WORKFLOW_SUGGESTIONS.cafe });
    assert.deepEqual(await read(), { ...expected, kitchenPrints: 0, kitchenTickets: 0 });
    await tx.shopSettings.update({ where, data: WORKFLOW_SUGGESTIONS.restaurant });
    assert.deepEqual(await read(), { unpaidDineIn: 0, kitchenPrints: 0, kitchenTickets: 0 });
    await tx.shopSettings.update({ where, data: rules });
    assert.deepEqual(await read(), expected);
  }));

test("catalog checks respect shop schedules, archives, stock, returns and linked required choices", () =>
  scenario(async (tx) => {
    const catalog = async () => (await readShopSetup(tx, now)).catalog;
    const base = await catalog();
    const names = { nameEn: randomUUID(), nameMy: "Test", nameTh: "Test" };
    const category = async (data = {}) =>
      (await tx.category.create({ data: { ...names, nameEn: randomUUID(), ...data } })).id;
    const categoryId = await category();
    const special = await category({ scheduledOnly: true });
    const hidden = await category({ isActive: false });
    const product = async (data: Partial<Prisma.MenuItemUncheckedCreateInput> = {}) =>
      tx.menuItem.create({
        data: {
          ...names,
          categoryId,
          price: 50,
          sendToKitchen: false,
          hasStockTracking: true,
          stock: 2,
          sku: randomUUID(),
          ...data,
        },
      });
    await product();
    await product({ stock: 0, isAvailable: false });
    await product({ sku: null });
    await product({ isActive: false });
    await product({ categoryId: hidden });
    await product({ isAvailable: false });
    await product({ price: 0 });
    const extra = await product({ categoryId: special, sendToKitchen: true });
    const dish = await product({ sendToKitchen: true, allowModifiers: true });
    await tx.modifierGroup.create({
      data: {
        ...names,
        menuItems: { create: { menuItemId: dish.id, minSelection: 1 } },
        options: { create: { ...names, linkedMenuItemId: extra.id } },
      },
    });
    const first = await catalog();
    assert.equal(first.categories, base.categories + 2);
    assert.equal(first.active, base.active + 7);
    assert.equal(first.available, base.available + 2);
    for (const key of [
      "soldOut",
      "limitedReturns",
      "hidden",
      "offSchedule",
      "paused",
      "missingPrice",
      "blockedChoices",
    ] as const)
      assert.equal(first[key], base[key] + 1, key);
    await tx.dailySpecial.create({ data: { dayOfWeek: shopWeekday(now), menuItemId: extra.id } });
    const next = await catalog();
    assert.equal(next.available, first.available + 2);
    assert.equal(next.prepared, base.prepared + 2);
    assert.equal(next.offSchedule, base.offSchedule);
    assert.equal(next.blockedChoices, base.blockedChoices);
  }));
