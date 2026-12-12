import assert from "node:assert/strict";
import test from "node:test";
import {
  addOrderItemSchema,
  cancelOrderItemsSchema,
  createOrderSchema,
  updateOrderDeliveryFeeSchema,
} from "../../src/validators/order.validator";

const uuid = "11111111-1111-4111-8111-111111111111";

test("createOrderSchema accepts a valid customer order", () => {
  const result = createOrderSchema.parse({
    orderType: "DINE_IN",
    tableNumber: "12",
    items: [{ menuItemId: uuid, quantity: 2, addOnIds: [uuid], modifierOptionIds: [uuid] }],
  });

  assert.equal(result.orderType, "DINE_IN");
  assert.equal(result.items[0]?.quantity, 2);
});

test("createOrderSchema rejects empty carts and invalid quantities", () => {
  assert.equal(createOrderSchema.safeParse({ orderType: "DINE_IN", items: [] }).success, false);
  assert.equal(
    createOrderSchema.safeParse({
      orderType: "DINE_IN",
      items: [{ menuItemId: uuid, quantity: 0 }],
    }).success,
    false,
  );
});

test("delivery fee and staff-added item schemas coerce numeric form input safely", () => {
  assert.equal(updateOrderDeliveryFeeSchema.parse({ deliveryFee: "25" }).deliveryFee, 25);

  const customItem = addOrderItemSchema.parse({
    type: "CUSTOM",
    name: "Manual soup",
    quantity: "2",
    unitPrice: "45",
    printToKitchen: true,
  });

  assert.equal(customItem.type, "CUSTOM");
  if (customItem.type !== "CUSTOM") {
    throw new Error("Expected custom order item");
  }
  assert.equal(customItem.quantity, 2);
  assert.equal(customItem.unitPrice, 45);
});

test("cancellation requires at least one valid order item id", () => {
  assert.equal(cancelOrderItemsSchema.safeParse({ orderItemIds: [] }).success, false);
  assert.equal(cancelOrderItemsSchema.safeParse({ orderItemIds: [uuid] }).success, true);
});
