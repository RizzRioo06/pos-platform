import { z } from "zod";

export const createDailyItemSchema = z.object({
  nameEn: z.string().min(1, "English name required"),
  nameMy: z.string().min(1, "Myanmar name required").optional(),
  nameTh: z.string().min(1, "Thai name required").optional(),
  categoryId: z.string().uuid("Invalid category ID"),
  mainPrice: z.number().positive("Main price must be positive"),
  addOnPrice: z.number().nonnegative("Add-on price cannot be negative"),
  modifierGroupId: z.string().uuid("Invalid modifier group ID"),
});
