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

const imagePathSchema = z.string().startsWith("/uploads/");

export const createMenuSchema = z
  .object({
    categoryId: z.string().uuid(),
    nameEn: z.string().min(1),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    descriptionEn: z.string().min(1).optional(),
    descriptionMy: z.string().min(1).optional(),
    descriptionTh: z.string().min(1).optional(),
    price: z.preprocess(toNumber, z.number().positive()),
    boxFeeEnabled: z.preprocess(toBoolean, z.boolean()).optional(),
    boxFee: z.preprocess(toNumber, z.number().nonnegative()).optional(),
    imageUrl: imagePathSchema.optional(),
    isAvailable: z.preprocess(toBoolean, z.boolean()).optional(),
    allowAddOns: z.preprocess(toBoolean, z.boolean()).optional(),
    allowModifiers: z.preprocess(toBoolean, z.boolean()).optional(),
    hasStockTracking: z.preprocess(toBoolean, z.boolean()).optional(),
    stock: z.preprocess(toNumber, z.number().int().nonnegative()).optional(),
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
    categoryId: z.string().uuid().optional(),
    nameEn: z.string().min(1).optional(),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    descriptionEn: z.string().min(1).optional(),
    descriptionMy: z.string().min(1).optional(),
    descriptionTh: z.string().min(1).optional(),
    price: z.preprocess(toNumber, z.number().positive()).optional(),
    boxFeeEnabled: z.preprocess(toBoolean, z.boolean()).optional(),
    boxFee: z.preprocess(toNumber, z.number().nonnegative()).optional(),
    imageUrl: imagePathSchema.optional(),
    isAvailable: z.preprocess(toBoolean, z.boolean()).optional(),
    allowAddOns: z.preprocess(toBoolean, z.boolean()).optional(),
    allowModifiers: z.preprocess(toBoolean, z.boolean()).optional(),
    hasStockTracking: z.preprocess(toBoolean, z.boolean()).optional(),
    stock: z.preprocess(toNumber, z.number().int().nonnegative()).optional(),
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
  stock: z.preprocess(toNumber, z.number().int().nonnegative()),
});

export const updateAvailabilitySchema = z.object({
  isAvailable: z.preprocess(toBoolean, z.boolean()),
});
