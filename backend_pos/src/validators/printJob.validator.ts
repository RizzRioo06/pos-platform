import { PrintJobStatus, PrintJobType } from "@prisma/client";
import { z } from "zod";

export const listPrintJobsQuerySchema = z.object({
  printerId: z.string().trim().optional(),
  branchId: z.string().trim().optional(),
  androidDeviceId: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const claimPrintJobsSchema = z.object({
  refundReceipts: z.boolean().optional(),
  splitReceipts: z.boolean().optional(),
  printerId: z.string().trim().min(1).optional(),
  branchId: z.string().trim().min(1).optional(),
  androidDeviceId: z.string().trim().min(1),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const printJobIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const printJobAckSchema = z.object({
  printerId: z.string().trim().min(1),
  androidDeviceId: z.string().trim().min(1),
  status: z.nativeEnum(PrintJobStatus),
  timestamp: z.string().datetime().optional(),
  attemptNumber: z.number().int().min(0).optional(),
  retryable: z.boolean().optional(),
  errorCode: z.string().trim().nullable().optional(),
  errorMessage: z.string().trim().nullable().optional(),
});

export const createPrintJobSchema = z.object({
  orderId: z.string().uuid(),
  printType: z.nativeEnum(PrintJobType),
  payload: z.record(z.string(), z.unknown()),
  priority: z.number().int().optional(),
  idempotencyKey: z.string().trim().min(1).max(255).optional(),
});

export const kitchenReprintPreviewSchema = z.object({
  orderIds: z
    .array(z.string().uuid())
    .min(1)
    .max(30)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate source orders are not allowed"),
});

export const kitchenReprintSchema = z.object({
  intentId: z.string().uuid(),
  previewToken: z.string().min(1).max(12000),
  // Optional for new requests; accept and preserve legacy reasons on stored retries.
  reason: z.string().trim().max(300).optional().default(""),
  deviceId: z.string().trim().min(1).max(100),
  confirmed: z.literal(true),
  sameSeatingConfirmed: z.boolean(),
  paperSize: z.enum(["58mm", "80mm"]),
  kitchenLanguage: z.enum(["EN", "MM"]),
});

export type KitchenReprintInput = z.infer<typeof kitchenReprintSchema>;
