import { z } from "zod";

export const createCategorySchema = z.object({
  scheduledOnly: z.boolean().optional(),
  nameEn: z.string().min(1),
  nameMy: z.string().min(1).optional(),
  nameTh: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  orderIndex: z.number().int().nonnegative().optional(),
});

export const updateCategorySchema = z
  .object({
    scheduledOnly: z.boolean().optional(),
    nameEn: z.string().min(1).optional(),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    isActive: z.boolean().optional(),
    orderIndex: z.number().int().nonnegative().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });
