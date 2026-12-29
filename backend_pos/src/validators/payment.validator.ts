import { money } from "./money";
import { z } from "zod";

// ============================================================================
// Order Reference Parameter Schema
// ============================================================================

export const orderNumberParamSchema = z.object({
  orderId: z.string().min(1, "Order reference is required"),
});

export type OrderNumberParam = z.infer<typeof orderNumberParamSchema>;

// ============================================================================
// Confirm Payment Schema
// ============================================================================

export const confirmPaymentSchema = z
  .object({
    paymentMethod: z.enum(["CASH", "PROMPTPAY"]),
    receivedAmount: money.positive().optional(),
    paymentNote: z.string().max(500).optional(),
  })
  .refine(
    (data) => {
      if (data.paymentMethod === "CASH" && data.receivedAmount == null) {
        return false;
      }
      return true;
    },
    {
      message: "receivedAmount is required for CASH payments",
      path: ["receivedAmount"],
    },
  );

export type ConfirmPaymentInput = z.infer<typeof confirmPaymentSchema>;

export const confirmOrderGroupPaymentSchema = confirmPaymentSchema.and(
  z.object({
    expectedTotal: money.optional(),
    orderIds: z
      .array(z.string().uuid("Invalid order ID"))
      .min(1, "Select at least one order")
      .max(200, "Cannot confirm more than 200 orders at once")
      .refine((ids) => new Set(ids).size === ids.length, "Order IDs must be unique"),
  }),
);

export type ConfirmOrderGroupPaymentInput = z.infer<typeof confirmOrderGroupPaymentSchema>;
