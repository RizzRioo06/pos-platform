import assert from "node:assert/strict";
import test from "node:test";
import { confirmPaymentSchema } from "../../src/validators/payment.validator";
import {
  addOrderItemSchema,
  updateOrderDeliveryFeeSchema,
} from "../../src/validators/order.validator";
import {
  calculateGrandTotal,
  calculateOrderItemTotal,
} from "../../src/services/orderCalculation.service";

test("checkout amounts reject fractional cents and values beyond database precision", () => {
  for (const amount of [0.001, 10.555, 100_000_000, -1]) {
    assert(
      !confirmPaymentSchema.safeParse({ paymentMethod: "CASH", receivedAmount: amount }).success,
    );
    assert(
      !addOrderItemSchema.safeParse({
        type: "CUSTOM",
        name: "Test",
        quantity: 1,
        unitPrice: amount,
      }).success,
    );
    assert(!updateOrderDeliveryFeeSchema.safeParse({ deliveryFee: amount }).success);
  }
  assert(confirmPaymentSchema.safeParse({ paymentMethod: "CASH", receivedAmount: 0.29 }).success);
  assert.equal(calculateOrderItemTotal({ basePrice: 1.005, quantity: 1 }), 1.01);
  assert.equal(
    calculateGrandTotal([{ basePrice: 0.1, quantity: 3, addOns: [{ price: 0.2 }] }], 0.1),
    1,
  );
});
