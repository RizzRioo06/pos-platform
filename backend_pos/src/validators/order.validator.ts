import { z } from "zod";

const toNumber = (value: unknown) => {
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return value;
};

// ============================================================================
// Order Item Schema
// ============================================================================

export const orderItemSchema = z.object({
  menuItemId: z.string().uuid("Invalid menu item ID"),
  quantity: z.number().int("Quantity must be an integer").min(1, "Quantity must be at least 1"),
  addOnIds: z.array(z.string().uuid()).optional(),
  modifierOptionIds: z.array(z.string().uuid()).optional(),
  customerNote: z.string().max(500, "Customer note must be max 500 characters").optional(),
});

export type OrderItemInput = z.infer<typeof orderItemSchema>;

// ============================================================================
// Create Order Schema
// ============================================================================

export const createOrderSchema = z.object({
  orderType: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]),
  tableId: z.string().uuid("Invalid table ID").nullable().optional(),
  tableNumber: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  customerPhone: z.string().max(40, "Customer phone must be max 40 characters").nullable().optional(),
  orderNote: z.string().max(500, "Order note must be max 500 characters").nullable().optional(),
  deliveryAddress: z.string().nullable().optional(),
  deliverySessionId: z.string().max(80).nullable().optional(),
  deliverySessionCode: z.string().max(20).nullable().optional(),
  deliveryFee: z.number().nonnegative("Delivery fee cannot be negative").optional(),
  items: z.array(orderItemSchema).min(1, "Order must contain at least one item"),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

// ============================================================================
// Order ID Param Schema
// ============================================================================

export const orderIdParamSchema = z.object({
  id: z.string().uuid("Invalid order ID"),
});

export type OrderIdParam = z.infer<typeof orderIdParamSchema>;

// ============================================================================
// Update Order Status Schema
// ============================================================================

export const updateOrderStatusSchema = z.object({
  status: z.enum(["OPEN", "COMPLETED", "CANCELLED"]),
});

export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;

export const updateOrderDeliveryFeeSchema = z.object({
  deliveryFee: z.preprocess(toNumber, z.number().nonnegative("Delivery fee cannot be negative")),
});

export type UpdateOrderDeliveryFeeInput = z.infer<typeof updateOrderDeliveryFeeSchema>;

export const cancelOrderItemsSchema = z.object({
  orderItemIds: z.array(z.string().uuid("Invalid order item ID")).min(1, "Select at least one item"),
});

export type CancelOrderItemsInput = z.infer<typeof cancelOrderItemsSchema>;

export const addOrderItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("MENU_ITEM"),
    menuItemId: z.string().uuid("Invalid menu item ID"),
    quantity: z.preprocess(toNumber, z.number().int("Quantity must be an integer").min(1)),
    customerNote: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    type: z.literal("CUSTOM"),
    name: z.string().trim().min(1, "Custom item name is required").max(120),
    quantity: z.preprocess(toNumber, z.number().int("Quantity must be an integer").min(1)),
    unitPrice: z.preprocess(toNumber, z.number().nonnegative("Unit price cannot be negative")),
    reason: z.string().trim().max(500).nullable().optional(),
    printToKitchen: z.boolean().optional(),
  }),
]);

export type AddOrderItemInput = z.infer<typeof addOrderItemSchema>;
