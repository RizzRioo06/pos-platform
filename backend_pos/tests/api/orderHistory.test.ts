import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { prisma } from "../../src/config/prisma";
import { generateOrderNumber } from "../../src/services/orderNumber.service";
import { orderListQuery } from "../../src/validators/order.validator";
import { validateOrderItems } from "../../src/services/orderValidation.service";
import { listOrders } from "../../src/services/order.service";
import { shopDayBounds } from "../../src/services/shopDayBounds";
import { shopDateLabel } from "../../src/utils/shopCalendar";
import { getOrderGroupPaymentReview } from "../../src/services/payment.service";
import { expenseDay, getExpenses } from "../../src/services/expense.service";
import { getExpensesDetail } from "../../src/services/report.service";

const marker = randomUUID();
const tableId = randomUUID();
const order = (createdAt: Date, orderNumber = randomUUID() as string) => ({
  orderType: "DINE_IN" as const,
  orderNumber,
  createdAt,
  subtotal: 50,
  grandTotal: 50,
  orderNote: marker,
  tableNumber: "07",
});
before(() => assertSafeTestDatabase());
after(async () => {
  assertSafeTestDatabase();
  await prisma.order.deleteMany({ where: { orderNote: marker } });
  await prisma.table.deleteMany({ where: { id: tableId } });
  await prisma.expense.deleteMany({ where: { title: marker } });
  await prisma.$disconnect();
});

test("shop midnight bounds date history but never narrows the payable group", async () => {
  const shopDay = "2087-01-01";
  const { gte, lt } = await shopDayBounds({ startDateLabel: shopDay, endDateLabel: shopDay });
  assert.equal(shopDateLabel(gte), shopDay);
  assert.equal(shopDateLabel(new Date(+gte - 1)), "2086-12-31");
  await prisma.table.create({ data: { id: tableId, name: marker } });
  const rows = await Promise.all(
    [+gte - 1, +gte, +lt - 1, +lt].map((time) =>
      prisma.order.create({ data: { ...order(new Date(time)), tableId } }),
    ),
  );
  const history = await listOrders(orderListQuery.parse({ tableId, shopDay }));
  assert.deepEqual(
    history.orders.map((o) => o.id),
    [rows[2]!.id, rows[1]!.id],
  );
  const page = await listOrders(
    orderListQuery.parse({ tableId, shopDay, view: "tableSummary", limit: 1 }),
  );
  assert.ok(page.nextCursor);
  assert.equal("items" in page.orders[0]!, false);
  assert.equal("orderNote" in page.orders[0]!, false);
  assert.equal("items" in history.orders[0]!, true);
  const next = await listOrders(
    orderListQuery.parse({
      tableId,
      shopDay,
      view: "tableSummary",
      limit: 1,
      cursor: page.nextCursor,
    }),
  );
  assert.deepEqual(
    [...page.orders, ...next.orders].map((o) => o.id),
    history.orders.map((o) => o.id),
  );
  assert.equal(next.nextCursor, null);
  const legacy = await listOrders(orderListQuery.parse({ tableId, startDate: gte, endDate: gte }));
  assert.deepEqual(
    legacy.orders.map((o) => o.id),
    [rows[1]!.id],
  );
  const review = await getOrderGroupPaymentReview(rows[1]!.id);
  assert.equal(review.orders.length, 4);
  assert.equal(review.totalAmount, 200);
  assert.throws(() => orderListQuery.parse({ shopDay, endDate: lt }));
  assert.throws(() => orderListQuery.parse({ shopDay: "2087-02-29" }));
  for (let i = 0; i < 2; i++) {
    const single = await prisma.order.create({ data: order(gte) });
    assert.deepEqual(
      (await getOrderGroupPaymentReview(single.id)).orders.map((o) => o.id),
      [single.id],
    );
  }
});

test("number allocation skips gaps, respects older prefixes and serializes competing inserts", async () => {
  const day = "2088-01-01";
  const { gte } = await shopDayBounds({ startDateLabel: day, endDateLabel: day });
  const prefix = "ORD-20880101-";
  assert.equal(await prisma.order.count({ where: { orderNumber: { startsWith: prefix } } }), 0);
  const reserve = async () =>
    prisma.$transaction(async (tx) => {
      const number = await generateOrderNumber(tx, gte);
      await tx.order.create({ data: order(gte, number) });
      return number;
    });
  assert.equal(await reserve(), prefix + "001");
  await prisma.order.createMany({
    data: ["003", "manual-007"].map((suffix) => order(new Date(+gte - 1), prefix + suffix)),
  });
  assert.equal(await reserve(), prefix + "004");
  await prisma.order.create({ data: order(gte, prefix + "999") });
  assert.deepEqual((await Promise.all([reserve(), reserve()])).sort(), [
    prefix + "1000",
    prefix + "1001",
  ]);
});

test("manual accounting labels and purchase instants agree across expense lists and reports", async () => {
  const day = "2089-01-02";
  const { gte } = await shopDayBounds({ startDateLabel: day, endDateLabel: day });
  const manual = { title: marker, type: "OTHER" as const, amount: 10, expense_date: new Date(day) };
  assert.equal(expenseDay(manual), day);
  await prisma.expense.createMany({
    data: [
      manual,
      { ...manual, type: "INVENTORY", expense_date: gte },
      { ...manual, type: "INVENTORY", expense_date: new Date(+gte - 1) },
    ],
  });
  const list = (await getExpenses({ date: day })).filter((e) => e.title === marker);
  assert.deepEqual(
    list.map((e) => e.accountingDay),
    [day, day],
  );
  const report = await getExpensesDetail({ start: day, end: day });
  for (const group of [report.inventory, report.other]) {
    assert.deepEqual(
      group.filter((e) => e.name === marker).map((e) => e.date),
      [day],
    );
  }
});

test("batch loading preserves required choices, repeated products and per-line validation", async () => {
  const names = { nameEn: marker, nameTh: "Test", nameMy: "Test" };
  const item = randomUUID(),
    plain = randomUUID(),
    option = randomUUID();
  try {
    await prisma.category.create({ data: { id: marker, ...names } });
    await prisma.menuItem.createMany({
      data: [item, plain].map((id) => ({
        ...names,
        id,
        categoryId: marker,
        price: 10,
        allowModifiers: id === item,
        allowAddOns: id === item,
      })),
    });
    await prisma.modifierGroup.create({
      data: {
        id: marker,
        ...names,
        options: { create: { id: option, ...names, extraPrice: 5 } },
        menuItems: { create: { menuItemId: item, minSelection: 1 } },
      },
    });
    await prisma.addOn.create({
      data: { id: marker, ...names, price: 2, menuItems: { create: { menuItemId: item } } },
    });
    const configured = {
      menuItemId: item,
      quantity: 1,
      modifierOptionIds: [option],
      addOnIds: [marker],
    };
    const simple = { menuItemId: plain, quantity: 1 };
    const result = await validateOrderItems([
      configured,
      simple,
      { ...configured, quantity: 3, addOnIds: [] },
    ]);
    assert.deepEqual(
      result.map((r) => [
        r.menuItem.id,
        r.input.quantity,
        r.addOns.length,
        r.modifierOptions.length,
      ]),
      [
        [item, 1, 1, 1],
        [plain, 1, 0, 0],
        [item, 3, 0, 1],
      ],
    );
    assert.equal("modifierGroups" in result[0]!.menuItem, false);
    await assert.rejects(
      validateOrderItems([simple, { ...configured, modifierOptionIds: [] }]),
      /Required modifier/,
    );
    await assert.rejects(
      validateOrderItems([configured, { ...simple, addOnIds: [marker] }]),
      /does not allow add-ons/,
    );
    await assert.rejects(
      validateOrderItems([{ ...configured, modifierOptionIds: [option, option] }]),
      /Duplicate modifier/,
    );
  } finally {
    await prisma.menuItem.deleteMany({ where: { categoryId: marker } });
    await prisma.modifierGroup.deleteMany({ where: { id: marker } });
    await prisma.addOn.deleteMany({ where: { id: marker } });
    await prisma.category.deleteMany({ where: { id: marker } });
  }
});

test("shop day ranges include both sides of a clock change without gaps", async () => {
  for (const [day, next, hours] of [
    ["2026-03-08", "2026-03-09", 23],
    ["2026-11-01", "2026-11-02", 25],
  ] as const) {
    const { gte, lt } = await shopDayBounds({ startDateLabel: day, endDateLabel: day });
    assert.equal(shopDateLabel(gte), day);
    assert.equal(shopDateLabel(new Date(+lt - 1)), day);
    assert.equal(shopDateLabel(lt), next);
    if (process.env.SHOP_TIME_ZONE === "America/New_York")
      assert.equal((+lt - +gte) / 3600000, hours);
  }
});
