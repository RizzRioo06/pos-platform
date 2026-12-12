import assert from "node:assert/strict";
import test from "node:test";
import {
  getCustomerOrderSignal,
  getCustomerPaymentSignal,
  getCustomerSubscriptionRooms,
  getStaffSocketIdentity,
} from "../../src/socket";
import { signToken } from "../../src/utils/jwt";

const TABLE_ID = "11111111-1111-4111-8111-111111111111";
const ORDER_ID = "22222222-2222-4222-8222-222222222222";

test("staff socket identity requires a valid signed staff token", () => {
  assert.throws(() => getStaffSocketIdentity(undefined), /Authentication required/);
  assert.throws(() => getStaffSocketIdentity("not-a-jwt"));

  const token = signToken({ sub: "staff-user-id", role: "WAITER" }, "5m");
  assert.deepEqual(getStaffSocketIdentity(token), {
    id: "staff-user-id",
    role: "WAITER",
  });
});

test("customer subscriptions accept only UUID table and order rooms", () => {
  assert.deepEqual(
    getCustomerSubscriptionRooms({
      tableId: TABLE_ID,
      orderIds: [ORDER_ID, "invalid-order", ORDER_ID],
    }),
    [`table:${TABLE_ID}`, `order:${ORDER_ID}`],
  );
  assert.deepEqual(
    getCustomerSubscriptionRooms({ tableId: "../../staff", orderIds: "not-an-array" }),
    [],
  );
});

test("customer order subscriptions are capped", () => {
  const orderIds = Array.from({ length: 60 }, (_, index) => {
    const suffix = String(index).padStart(12, "0");
    return `33333333-3333-4333-8333-${suffix}`;
  });

  assert.equal(getCustomerSubscriptionRooms({ orderIds }).length, 50);
});

test("customer order signals never contain full order or personal data", () => {
  const signal = getCustomerOrderSignal({
    id: ORDER_ID,
    tableId: TABLE_ID,
    customerName: "Private customer",
    deliveryAddress: "Private address",
    total: 100,
    items: [{ name: "Private item" }],
  } as any);

  assert.deepEqual(signal, { orderId: ORDER_ID });
  assert.deepEqual(Object.keys(signal), ["orderId"]);
});

test("customer payment signals contain only affected order IDs", () => {
  const signal = getCustomerPaymentSignal({
    orderIds: [ORDER_ID],
    totalAmount: 100,
    paymentMethod: "CASH",
    paymentNote: "Private note",
    orders: [
      {
        id: ORDER_ID,
        tableId: TABLE_ID,
        paymentStatus: "PAID",
        receivedAmount: 120,
        changeAmount: 20,
      },
    ],
  });

  assert.deepEqual(signal, { orderIds: [ORDER_ID] });
  assert.deepEqual(Object.keys(signal), ["orderIds"]);
});
