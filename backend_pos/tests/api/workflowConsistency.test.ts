import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { Client } from "pg";
import { getMenuItemModifiers } from "../../src/services/modifier.service";
import { validateOrderItems } from "../../src/services/orderValidation.service";
import { prisma } from "../../src/config/prisma";
import { assertSafeTestDatabase } from "../helpers/testDatabase";
import { addOrderItem, createOrder, cancelOrder } from "../../src/services/order.service";
import { addOrderItemSchema } from "../../src/validators/order.validator";
import * as kitchen from "../../src/services/kitchen.service";
import {
  confirmOrderGroupPayment,
  getOrderGroupPaymentReview,
} from "../../src/services/payment.service";

const category = randomUUID();
const groupId = randomUUID();
const optionId = randomUUID();
const addOnId = randomUUID();
const prepared = randomUUID();
const retail = randomUUID();
const names = { nameEn: category, nameMy: "Test", nameTh: "Test" };
const configured = {
  type: "MENU_ITEM" as const,
  menuItemId: prepared,
  quantity: 2,
  addOnIds: [addOnId],
  modifierOptionIds: [optionId],
};
before(async () => {
  assertSafeTestDatabase();
  await prisma.category.create({ data: { id: category, ...names } });
  await prisma.menuItem.createMany({
    data: [prepared, retail].map((id) => ({
      id,
      categoryId: category,
      ...names,
      nameEn: id,
      sku: id,
      price: 10,
      sendToKitchen: id === prepared,
      allowModifiers: id === prepared,
      allowAddOns: id === prepared,
      boxFeeEnabled: id === prepared,
      boxFee: 2,
      hasStockTracking: true,
      stock: 50,
    })),
  });
  await prisma.modifierGroup.create({
    data: {
      id: groupId,
      ...names,
      options: { create: { id: optionId, ...names, extraPrice: 5 } },
      menuItems: { create: { menuItemId: prepared, minSelection: 1 } },
    },
  });
  await prisma.addOn.create({
    data: { id: addOnId, ...names, price: 3, menuItems: { create: { menuItemId: prepared } } },
  });
});
after(async () => {
  assertSafeTestDatabase();
  await prisma.order.deleteMany({ where: { orderNote: category } });
  await prisma.menuItem.deleteMany({ where: { categoryId: category } });
  await prisma.modifierGroup.deleteMany({ where: { id: groupId } });
  await prisma.addOn.deleteMany({ where: { id: addOnId } });
  await prisma.category.deleteMany({ where: { id: category } });
  await prisma.$disconnect();
});
const stock = async (id: string) =>
  (await prisma.menuItem.findUniqueOrThrow({ where: { id } })).stock;
const open = (orderType: "DINE_IN" | "DELIVERY" | "TAKEAWAY", automaticKitchen = true) =>
  prisma.order.create({
    data: {
      orderNumber: randomUUID(),
      orderNote: category,
      orderType,
      automaticKitchen,
      subtotal: 0,
      grandTotal: 0,
    },
  });
const tickets = async (orderId: string) =>
  (await prisma.printJob.count({ where: { orderId, printType: "KITCHEN" } })) +
  (await prisma.kitchenTicket.count({ where: { orderId } }));

test("later additions enforce required choices and roll back rejected stock and kitchen changes", async () => {
  const o = await open("DINE_IN");
  const before = await stock(prepared);
  for (const [body, message] of [
    [{ ...configured, modifierOptionIds: [] }, /Required modifier/],
    [{ ...configured, modifierOptionIds: [optionId, optionId] }, /Duplicate modifier/],
    [{ ...configured, addOnIds: [randomUUID()] }, /Add-on not found/],
    [{ ...configured, menuItemId: retail }, /does not allow add-ons/],
  ] as const)
    await assert.rejects(addOrderItem(o.id, addOrderItemSchema.parse(body)), message);
  assert.equal(await stock(prepared), before);
  assert.equal(await tickets(o.id), 0);
  assert.equal(await prisma.orderItem.count({ where: { orderId: o.id } }), 0);
});

test("later additions match the register price and preserve selected options, stock and routing", async () => {
  const input = addOrderItemSchema.parse({
    ...configured,
    customerNote: "Light ice",
    unitPrice: 1,
  });
  const { order } = await createOrder({
    orderType: "TAKEAWAY",
    orderNote: category,
    items: [configured],
  });
  assert.equal(order.grandTotal.toNumber(), 40);
  for (const type of ["DINE_IN", "TAKEAWAY", "DELIVERY"] as const) {
    const o = await open(type, type !== "TAKEAWAY");
    const before = await stock(prepared);
    const result = await addOrderItem(o.id, input);
    const line = result.items[0]!;
    assert.equal(line.lineTotal.toNumber(), type === "DINE_IN" ? 36 : 40);
    assert.equal(line.customerNote, "Light ice");
    assert.equal(line.addOns[0]?.addOnId, addOnId);
    assert.equal(line.modifiers[0]?.modifierOptionId, optionId);
    assert.equal(await stock(prepared), before! - 2);
    assert.equal(await tickets(o.id), o.automaticKitchen ? 1 : 0);
    const goodsBefore = await stock(retail);
    const mixed = await addOrderItem(o.id, { type: "MENU_ITEM", menuItemId: retail, quantity: 1 });
    assert.equal(await tickets(o.id), o.automaticKitchen ? 1 : 0);
    assert.equal(mixed.grandTotal.toNumber(), line.lineTotal.toNumber() + 10);
    assert.equal((await getOrderGroupPaymentReview(o.id)).totalAmount, mixed.grandTotal.toNumber());
    const goods = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: o.id, menuItemId: retail },
      include: { retailCost: true },
    });
    assert.ok(goods.retailCost);
    assert.equal(await stock(retail), goodsBefore! - 1);
    await cancelOrder(o.id);
    assert.equal(await stock(retail), goodsBefore);
    assert.equal(await stock(prepared), before);
  }
});

test("configured cart validation uses a bounded number of reads regardless of line count", async (t) => {
  const queries = t.mock.method(Client.prototype, "query");
  const calls = [];
  for (const length of [1, 10, 50]) {
    const start = queries.mock.callCount();
    const lines = await validateOrderItems(
      Array.from({ length }, (_, i) => ({
        ...configured,
        quantity: 1,
        customerNote: String(i),
      })),
    );
    calls.push(queries.mock.callCount() - start);
    assert.equal(lines.length, length);
    for (const [i, line] of lines.entries()) {
      assert.equal(line.input.customerNote, String(i));
      assert.equal(line.addOns[0]?.id, addOnId);
      assert.equal(line.modifierOptions[0]?.id, optionId);
    }
  }
  t.diagnostic("Validation database calls for 1/10/50 lines: " + calls.join("/"));
  assert.ok(calls[0]! > 0);
  assert.deepEqual(calls, [calls[0], calls[0], calls[0]]);
});

test("one cart cannot borrow assigned options from a different product", async () => {
  const foreign = randomUUID();
  await prisma.menuItem.create({
    data: {
      id: foreign,
      categoryId: category,
      ...names,
      price: 10,
      allowModifiers: true,
      allowAddOns: true,
    },
  });
  const other = { ...configured, menuItemId: foreign };
  await assert.rejects(validateOrderItems([configured, other]), /Add-on is not assigned/);
  await assert.rejects(
    validateOrderItems([configured, { ...other, addOnIds: [] }]),
    /Modifier option is not assigned/,
  );
  await assert.rejects(
    validateOrderItems([{ ...configured, addOnIds: [addOnId, addOnId] }]),
    /Add-on not found/,
  );
  await assert.rejects(
    validateOrderItems([{ ...configured, modifierOptionIds: [optionId, optionId.toUpperCase()] }]),
    /Duplicate modifier/,
  );
  const items = [
    configured,
    {
      ...configured,
      menuItemId: prepared.toUpperCase(),
      addOnIds: [],
      modifierOptionIds: [optionId.toUpperCase()],
    },
  ];
  const normal = await validateOrderItems(items);
  assert.deepEqual(normal, await validateOrderItems(items, true));
  assert.equal(normal[1]?.addOns.length, 0);
  assert.equal(normal[1]?.modifierOptions[0]?.id, optionId);
});

test("repeated tracked lines preserve contiguous movement balances, sellout, retry and reversal", async (t) => {
  const before = await stock(retail);
  assert.equal(before, 50);
  const cart = (quantities: number[]) => ({
    orderType: "TAKEAWAY" as const,
    orderNote: category,
    items: quantities.map((quantity) => ({ menuItemId: retail, quantity })),
  });
  await assert.rejects(createOrder(cart([30, 21])), {
    code: "STOCK_CONFLICT",
    details: {
      stockConflicts: [
        {
          menuItemId: retail,
          name: retail,
          availableQuantity: 50,
          requestedQuantity: 51,
          action: "REDUCE_QUANTITY",
        },
      ],
    },
  });
  assert.equal(await stock(retail), 50);
  const idempotencyKey = randomUUID();
  try {
    const queries = t.mock.method(Client.prototype, "query");
    const { order } = await createOrder(cart([2, 7, 41]), { idempotencyKey });
    t.diagnostic("Database calls for three tracked lines: " + queries.mock.callCount());
    const retry = await createOrder(cart([2, 7, 41]), { idempotencyKey });
    assert.equal(retry.created, false);
    assert.equal(retry.order.id, order.id);
    const inventory = () =>
      prisma.menuItem.findUniqueOrThrow({
        where: { id: retail },
        select: { stock: true, isAvailable: true },
      });
    assert.deepEqual(await inventory(), { stock: 0, isAvailable: false });
    await cancelOrder(order.id);
    assert.deepEqual(await inventory(), { stock: 50, isAvailable: true });
    const movements = await prisma.productMovement.findMany({
      where: { menuItemId: retail, reference: order.orderNumber },
      orderBy: { id: "asc" },
    });
    assert.deepEqual(
      movements.map((m) => [m.kind, m.before, m.after]),
      [
        ["SALE", 50, 48],
        ["SALE", 48, 41],
        ["SALE", 41, 0],
        ["CANCELLATION", 0, 50],
      ],
    );
  } finally {
    await prisma.orderIdempotencyKey.deleteMany({ where: { key: idempotencyKey } });
  }
});

test("an interrupted kitchen handoff rolls back the entire addition and permits one clean retry", async (t) => {
  const order = await open("DINE_IN");
  const before = await stock(prepared);
  const movements = () => prisma.productMovement.count({ where: { reference: order.orderNumber } });
  const failure = t.mock.method(kitchen, "kitchenMode", async () => {
    throw new Error("Simulated queue interruption");
  });
  await assert.rejects(addOrderItem(order.id, configured), /Simulated queue interruption/);
  failure.mock.restore();
  assert.equal(await stock(prepared), before);
  assert.equal(await movements(), 0);
  assert.equal(await tickets(order.id), 0);
  assert.equal(await prisma.orderItem.count({ where: { orderId: order.id } }), 0);
  assert.equal((await getOrderGroupPaymentReview(order.id)).totalAmount, 0);
  const result = await addOrderItem(order.id, configured);
  assert.equal(result.items.length, 1);
  assert.equal(await stock(prepared), before! - 2);
  assert.equal(await movements(), 1);
  assert.equal(await tickets(order.id), 1);
  await cancelOrder(order.id);
});

test("a racing cashier payment and item addition cannot settle a different stock total", async () => {
  const before = await stock(retail);
  const order = await open("TAKEAWAY", false);
  const item = { type: "MENU_ITEM" as const, menuItemId: retail, quantity: 1 };
  await addOrderItem(order.id, item);
  const [payment, addition] = await Promise.allSettled([
    confirmOrderGroupPayment({
      orderIds: [order.id],
      paymentMethod: "CASH",
      receivedAmount: 10,
      expectedTotal: 10,
    }),
    addOrderItem(order.id, item),
  ]);
  assert.notEqual(payment.status, addition.status);
  const stored = await prisma.order.findUniqueOrThrow({
    where: { id: order.id },
    include: { items: true },
  });
  const paid = payment.status === "fulfilled";
  if (payment.status === "rejected") assert.equal(payment.reason.code, "PAYMENT_GROUP_CHANGED");
  if (addition.status === "rejected") assert.equal(addition.reason.code, "ORDER_SETTLED");
  assert.equal(stored.paymentStatus, paid ? "PAID" : "UNPAID");
  assert.equal(stored.items.length, paid ? 1 : 2);
  assert.equal(stored.grandTotal.toNumber(), paid ? 10 : 20);
  assert.equal(await stock(retail), before! - stored.items.length);
  assert.equal(await tickets(order.id), 0);
  if (!paid) await cancelOrder(order.id);
});

test("a linked daily choice follows its own category while standalone choices stay usable", async () => {
  const extraCategory = randomUUID();
  const extra = randomUUID();
  const otherOption = randomUUID();
  const order = await open("TAKEAWAY");
  const before = await stock(prepared);
  await prisma.category.create({ data: { ...names, id: extraCategory, nameEn: extraCategory } });
  const assignment = {
    menuItemId_modifierGroupId: { menuItemId: prepared, modifierGroupId: groupId },
  };
  try {
    await prisma.menuItem.create({
      data: { ...names, id: extra, categoryId: extraCategory, price: 1, isDailyItem: true },
    });
    await prisma.modifierOption.update({
      where: { id: optionId },
      data: { linkedMenuItemId: extra },
    });
    await prisma.modifierOption.create({
      data: { ...names, id: otherOption, modifierGroupId: groupId },
    });
    await prisma.menuItemModifierGroup.update({
      where: assignment,
      data: { defaultModifierOptionId: optionId },
    });
    const choices = async () => (await getMenuItemModifiers(prepared))[0]!;
    assert.equal((await choices()).defaultModifierOptionId, optionId);
    for (const data of [{ scheduledOnly: true }, { scheduledOnly: false, isActive: false }]) {
      await prisma.category.update({ where: { id: extraCategory }, data });
      await assert.rejects(
        addOrderItem(order.id, addOrderItemSchema.parse(configured)),
        /Modifier option/,
      );
      await assert.rejects(
        createOrder({ orderNote: category, orderType: "TAKEAWAY", items: [configured] }),
        /Modifier option/,
      );
      const choice = await choices();
      assert.equal(choice.defaultModifierOptionId, null);
      assert.equal(choice.defaultModifierOption, null);
      assert.deepEqual(
        choice.modifierGroup.options.map((o) => o.id),
        [otherOption],
      );
      assert.equal(
        (await getMenuItemModifiers(prepared, true))[0]?.defaultModifierOptionId,
        optionId,
      );
      await validateOrderItems([{ ...configured, modifierOptionIds: [otherOption] }]);
    }
    assert.equal(await stock(prepared), before);
    assert.equal(await tickets(order.id), 0);
    await prisma.category.update({ where: { id: extraCategory }, data: { isActive: true } });
    assert.equal((await choices()).defaultModifierOptionId, optionId);
  } finally {
    await prisma.menuItemModifierGroup.update({
      where: assignment,
      data: { defaultModifierOptionId: null },
    });
    await prisma.modifierOption.deleteMany({ where: { id: otherOption } });
    await prisma.menuItem.deleteMany({ where: { id: extra } });
    await prisma.category.deleteMany({ where: { id: extraCategory } });
  }
});
