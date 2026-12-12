import { z } from "zod";

export const setDailySpecialSchema = z.object({
  menuItemId: z.string().uuid(),
});

export const dayOfWeekParamSchema = z.object({
  dayOfWeek: z.enum(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]),
});
