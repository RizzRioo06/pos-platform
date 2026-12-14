import { z } from "zod";

export const createDailyItemSchema = z.object({
  nameEn: z.string().min(1, "English name is required"),
  nameMy: z.string().optional(),
  nameTh: z.string().optional(),
  categoryId: z.string().uuid("Invalid category"),
  mainPrice: z.number().positive("Main price must be positive"),
  addOnPrice: z.number().nonnegative("Add-on price cannot be negative"),
  modifierGroupId: z.string().uuid("Invalid modifier group"),
});

export type CreateDailyItemFormData = z.infer<typeof createDailyItemSchema>;
