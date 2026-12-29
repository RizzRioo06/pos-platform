import { money } from "./money";
import { z } from "zod";

const toNumber = (value: unknown) => {
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return value;
};

const toBoolean = (value: unknown) => {
  if (typeof value === "string") {
    return value === "true" || value === "1";
  }
  return value;
};

const code = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/)
    .toUpperCase()
    .nullable()
    .optional();
const variantValue = z.string().trim().min(1).max(40).nullable().optional();
const catalogFields = {
  sku: code(64),
  barcode: code(80),
  productCode: code(64),
  variantSize: variantValue,
  variantColor: variantValue,
  sendToKitchen: z.boolean().optional(),
  initialStock: z.number().int().min(0).max(2147483647).optional(),
};
const imagePathSchema = z.string().startsWith("/uploads/");

export const createMenuSchema = z
  .object({
    ...catalogFields,
    categoryId: z.string().uuid(),
    nameEn: z.string().min(1),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    descriptionEn: z.string().min(1).optional(),
    descriptionMy: z.string().min(1).optional(),
    descriptionTh: z.string().min(1).optional(),
    price: z.preprocess(toNumber, money.positive()),
    boxFeeEnabled: z.preprocess(toBoolean, z.boolean()).optional(),
    boxFee: z.preprocess(toNumber, money).optional(),
    imageUrl: imagePathSchema.optional(),
    isAvailable: z.preprocess(toBoolean, z.boolean()).optional(),
    allowAddOns: z.preprocess(toBoolean, z.boolean()).optional(),
    allowModifiers: z.preprocess(toBoolean, z.boolean()).optional(),
    hasStockTracking: z.preprocess(toBoolean, z.boolean()).optional(),
    stock: z.preprocess(toNumber, z.number().int().nonnegative().max(2147483647)).optional(),
  })
  .refine(
    (data) => {
      // If hasStockTracking is true, stock must be provided
      if (data.hasStockTracking === true && data.stock == null) {
        return false;
      }
      return true;
    },
    {
      message: "Stock must be provided when enabling stock tracking",
      path: ["stock"],
    },
  );

export const updateMenuSchema = z
  .object({
    expectedStock: z.number().int().nonnegative().nullable().optional(),
    ...catalogFields,
    categoryId: z.string().uuid().optional(),
    nameEn: z.string().min(1).optional(),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    descriptionEn: z.string().min(1).optional(),
    descriptionMy: z.string().min(1).optional(),
    descriptionTh: z.string().min(1).optional(),
    price: z.preprocess(toNumber, money.positive()).optional(),
    boxFeeEnabled: z.preprocess(toBoolean, z.boolean()).optional(),
    boxFee: z.preprocess(toNumber, money).optional(),
    imageUrl: imagePathSchema.optional(),
    isAvailable: z.preprocess(toBoolean, z.boolean()).optional(),
    allowAddOns: z.preprocess(toBoolean, z.boolean()).optional(),
    allowModifiers: z.preprocess(toBoolean, z.boolean()).optional(),
    hasStockTracking: z.preprocess(toBoolean, z.boolean()).optional(),
    stock: z.preprocess(toNumber, z.number().int().nonnegative().max(2147483647)).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  })
  .refine(
    (data) => {
      // If enabling stock tracking (hasStockTracking = true), stock must be provided
      if (data.hasStockTracking === true && data.stock == null) {
        return false;
      }
      return true;
    },
    {
      message: "Stock must be provided when enabling stock tracking",
      path: ["stock"],
    },
  );

export const updateMenuStockSchema = z.object({
  expectedStock: z.number().int().nonnegative().optional(),
  stock: z.preprocess(toNumber, z.number().int().nonnegative().max(2147483647)),
});

export const updateAvailabilitySchema = z.object({
  isAvailable: z.preprocess(toBoolean, z.boolean()),
});

export const stockReceiptSchema = z.strictObject({
  supplierId: z.string().uuid().nullable().optional(),
  unitCost: money.nullable().optional(),
  reference: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/)
    .toUpperCase(),
  quantity: z.number().int().positive().max(2147483647),
  sku: z.string().max(64).nullable(),
});
export type StockReceipt = z.infer<typeof stockReceiptSchema>;
export const stockReceiptParams = z.object({ id: z.string().uuid() });
