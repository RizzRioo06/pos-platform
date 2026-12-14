import { z } from "zod";

const toNumber = (value: unknown) => {
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return value;
};

export const createAddonSchema = z.object({
  nameEn: z.string().min(1),
  nameMy: z.string().min(1).optional(),
  nameTh: z.string().min(1).optional(),
  price: z.preprocess(toNumber, z.number().positive()),
});

export const updateAddonSchema = z
  .object({
    nameEn: z.string().min(1).optional(),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    price: z.preprocess(toNumber, z.number().positive()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const assignAddOnsSchema = z.object({
  addOnIds: z.array(z.string().uuid()),
});
