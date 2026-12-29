import { money } from "./money";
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
  customerPhone: z
    .string()
    .max(40, "Customer phone must be max 40 characters")
    .nullable()
    .optional(),
  orderNote: z.string().max(500, "Order note must be max 500 characters").nullable().optional(),
  deliveryAddress: z.string().nullable().optional(),
  deliverySessionId: z.string().max(80).nullable().optional(),
  deliverySessionCode: z.string().max(20).nullable().optional(),
  deliveryFee: money.optional(),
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
  deliveryFee: z.preprocess(toNumber, money),
});

export type UpdateOrderDeliveryFeeInput = z.infer<typeof updateOrderDeliveryFeeSchema>;

export const cancelOrderItemsSchema = z.object({
  orderItemIds: z
    .array(z.string().uuid("Invalid order item ID"))
    .min(1, "Select at least one item"),
});

export type CancelOrderItemsInput = z.infer<typeof cancelOrderItemsSchema>;

export const addOrderItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("MENU_ITEM"),
    addOnIds: orderItemSchema.shape.addOnIds,
    modifierOptionIds: orderItemSchema.shape.modifierOptionIds,
    menuItemId: z.string().uuid("Invalid menu item ID"),
    quantity: z.preprocess(toNumber, z.number().int("Quantity must be an integer").min(1)),
    customerNote: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    type: z.literal("CUSTOM"),
    name: z.string().trim().min(1, "Custom item name is required").max(120),
    quantity: z.preprocess(toNumber, z.number().int("Quantity must be an integer").min(1)),
    unitPrice: z.preprocess(toNumber, money),
    reason: z.string().trim().max(500).nullable().optional(),
    printToKitchen: z.boolean().optional(),
  }),
]);

export type AddOrderItemInput = z.infer<typeof addOrderItemSchema>;

export const orderListQuery = z
  .object({
    orderType: createOrderSchema.shape.orderType.optional(),
    status: updateOrderStatusSchema.shape.status.optional(),
    paymentStatus: z.enum(["UNPAID", "PAID", "REFUNDED"]).optional(),
    view: z.literal("tableSummary").optional(),
    shopDay: z.iso
      .date()
      .refine((value) => !value.startsWith("0000-"))
      .optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    limit: z.coerce.number().int().positive().max(1000).default(60),
    cursor: z.string().uuid().optional(),
    tableId: z.string().uuid().optional(),
    deliverySessionId: z.string().min(1).max(80).optional(),
    orderIds: z
      .string()
      .transform((ids) => ids.split(","))
      .pipe(z.array(z.string().uuid()).min(1).max(200))
      .optional(),
  })
  .refine((filters) => !filters.shopDay || (!filters.startDate && !filters.endDate), {
    message: "Choose a shop day or a timestamp range",
  });
export type OrderListQuery = z.infer<typeof orderListQuery>;
