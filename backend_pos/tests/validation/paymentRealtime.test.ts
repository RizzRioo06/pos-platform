import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma";
import * as socket from "../../src/socket";
import { confirmOrderGroupPayment } from "../../src/services/payment.service";

const ORDER_ID = "22222222-2222-4222-8222-222222222222";
const TABLE_ID = "11111111-1111-4111-8111-111111111111";

const committedPayment = {
  orderIds: [ORDER_ID],
  orders: [
    {
      id: ORDER_ID,
      tableId: TABLE_ID,
      orderNumber: "TEST-ORDER",
      grandTotal: 85,
      paymentStatus: "PAID",
      paymentMethod: "CASH",
      paidAt: new Date("2026-11-14T00:00:00.000Z"),
      receivedAmount: 100,
      changeAmount: 15,
      paymentNote: null,
      status: "OPEN",
    },
  ],
  totalAmount: 85,
  paymentMethod: "CASH",
  paidAt: new Date("2026-11-14T00:00:00.000Z"),
  receivedAmount: 100,
  changeAmount: 15,
  paymentNote: null,
};

test("payment realtime emission happens only after a successful transaction", async () => {
  const originalTransaction = prisma.$transaction;
  const originalEmit = socket.emitPaymentConfirmed;
  const emitted: unknown[] = [];

  try {
    (prisma as any).$transaction = async () => committedPayment;
    (socket as any).emitPaymentConfirmed = (payment: unknown) => emitted.push(payment);

    const result = await confirmOrderGroupPayment({
      orderIds: [ORDER_ID],
      paymentMethod: "CASH",
      receivedAmount: 100,
    });

    assert.equal(result, committedPayment);
    assert.deepEqual(emitted, [committedPayment]);

    emitted.length = 0;
    (prisma as any).$transaction = async () => {
      throw new Error("transaction rolled back");
    };

    await assert.rejects(
      confirmOrderGroupPayment({
        orderIds: [ORDER_ID],
        paymentMethod: "CASH",
        receivedAmount: 100,
      }),
      /transaction rolled back/,
    );
    assert.equal(emitted.length, 0);
  } finally {
    (prisma as any).$transaction = originalTransaction;
    (socket as any).emitPaymentConfirmed = originalEmit;
  }
});

test("socket failure does not reverse an already committed payment", async () => {
  const originalTransaction = prisma.$transaction;
  const originalEmit = socket.emitPaymentConfirmed;

  try {
    (prisma as any).$transaction = async () => committedPayment;
    (socket as any).emitPaymentConfirmed = () => {
      throw new Error("socket unavailable");
    };

    const result = await confirmOrderGroupPayment({
      orderIds: [ORDER_ID],
      paymentMethod: "CASH",
      receivedAmount: 100,
    });
    assert.equal(result, committedPayment);
  } finally {
    (prisma as any).$transaction = originalTransaction;
    (socket as any).emitPaymentConfirmed = originalEmit;
  }
});
