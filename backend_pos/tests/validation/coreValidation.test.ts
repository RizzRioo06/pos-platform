import assert from "node:assert/strict";
import test from "node:test";
import { loginSchema } from "../../src/validators/auth.validator";
import { createMenuSchema, updateMenuSchema } from "../../src/validators/menu.validator";
import { assignModifierGroupsSchema } from "../../src/validators/modifier.validator";
import {
  confirmOrderGroupPaymentSchema,
  confirmPaymentSchema,
} from "../../src/validators/payment.validator";
import { printJobAckSchema } from "../../src/validators/printJob.validator";

const uuid = "11111111-1111-4111-8111-111111111111";

test("loginSchema validates email format and minimum password length", () => {
  assert.equal(
    loginSchema.safeParse({ email: "admin@example.com", password: "secret1" }).success,
    true,
  );
  assert.equal(loginSchema.safeParse({ email: "bad", password: "secret1" }).success, false);
  assert.equal(
    loginSchema.safeParse({ email: "admin@example.com", password: "123" }).success,
    false,
  );
});

test("createMenuSchema requires stock when stock tracking is enabled", () => {
  assert.equal(
    createMenuSchema.safeParse({
      categoryId: uuid,
      nameEn: "Mohinga",
      price: "60",
      hasStockTracking: "true",
    }).success,
    false,
  );

  const parsed = createMenuSchema.parse({
    categoryId: uuid,
    nameEn: "Mohinga",
    price: "60",
    hasStockTracking: "true",
    stock: "5",
  });

  assert.equal(parsed.price, 60);
  assert.equal(parsed.hasStockTracking, true);
  assert.equal(parsed.stock, 5);
});

test("updateMenuSchema rejects empty updates and invalid image paths", () => {
  assert.equal(updateMenuSchema.safeParse({}).success, false);
  assert.equal(
    updateMenuSchema.safeParse({ imageUrl: "https://example.com/image.jpg" }).success,
    false,
  );
  assert.equal(updateMenuSchema.safeParse({ imageUrl: "/uploads/menu/image.jpg" }).success, true);
});

test("assignModifierGroupsSchema accepts an explicit empty assignment list for clearing", () => {
  assert.equal(assignModifierGroupsSchema.safeParse({}).success, false);
  assert.equal(assignModifierGroupsSchema.safeParse({ modifierGroupIds: [] }).success, true);
  assert.equal(assignModifierGroupsSchema.safeParse({ assignments: [] }).success, true);
  assert.equal(
    assignModifierGroupsSchema.safeParse({
      modifierGroupIds: [uuid],
      assignments: [{ modifierGroupId: uuid }],
    }).success,
    false,
  );
});

test("confirmPaymentSchema requires received amount for cash payments only", () => {
  assert.equal(confirmPaymentSchema.safeParse({ paymentMethod: "CASH" }).success, false);
  assert.equal(
    confirmPaymentSchema.safeParse({ paymentMethod: "CASH", receivedAmount: 100 }).success,
    true,
  );
  assert.equal(confirmPaymentSchema.safeParse({ paymentMethod: "PROMPTPAY" }).success, true);
});

test("confirmOrderGroupPaymentSchema requires unique order IDs", () => {
  const secondUuid = "22222222-2222-4222-8222-222222222222";
  assert.equal(
    confirmOrderGroupPaymentSchema.safeParse({
      orderIds: [uuid, secondUuid],
      paymentMethod: "CASH",
      receivedAmount: 100,
    }).success,
    true,
  );
  assert.equal(
    confirmOrderGroupPaymentSchema.safeParse({
      orderIds: [uuid, uuid],
      paymentMethod: "PROMPTPAY",
    }).success,
    false,
  );
});

test("printJobAckSchema accepts valid lifecycle ack and rejects invalid status", () => {
  assert.equal(
    printJobAckSchema.safeParse({
      printerId: "kitchen",
      androidDeviceId: "simulator",
      status: "PRINTING",
      attemptNumber: 1,
    }).success,
    true,
  );
  assert.equal(
    printJobAckSchema.safeParse({
      printerId: "kitchen",
      androidDeviceId: "simulator",
      status: "DONE",
      attemptNumber: 1,
    }).success,
    false,
  );
});
