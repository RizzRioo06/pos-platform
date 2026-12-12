import { z } from "zod";

export const updateShopSettingsSchema = z.object({
  name: z.string().trim().min(1, "Shop name is required").max(120),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(60).nullable().optional(),
  taxId: z.string().trim().max(80).nullable().optional(),
  wifiSsid: z.string().trim().max(120).nullable().optional(),
  wifiPassword: z.string().trim().max(120).nullable().optional(),
  mapLink: z.string().trim().url("Map link must be a valid URL").max(500).nullable().optional(),
  facebookLink: z
    .string()
    .trim()
    .url("Facebook link must be a valid URL")
    .max(500)
    .nullable()
    .optional(),
});

export type UpdateShopSettingsInput = z.infer<typeof updateShopSettingsSchema>;

export const updateShowcaseSettingsSchema = z
  .object({
    showPublicPrices: z.boolean(),
  })
  .strict();

export type UpdateShowcaseSettingsInput = z.infer<typeof updateShowcaseSettingsSchema>;
