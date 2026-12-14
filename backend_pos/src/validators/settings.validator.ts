import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const optionalWebLink = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use an HTTP(S) link without credentials")
  .nullable()
  .optional();

export const updateShopSettingsSchema = z
  .object({
    name: z.string().trim().min(1, "Shop name is required").max(120).optional(),
    logoUrl: z
      .string()
      .trim()
      .regex(
        /^\/uploads\/images\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/i,
        "Choose an uploaded PNG, JPEG, or WebP logo",
      )
      .nullable()
      .optional(),
    address: optionalText(300),
    phone: optionalText(60),
    email: z
      .union([z.string().trim().email().max(254), z.literal("")])
      .nullable()
      .optional(),
    websiteUrl: optionalWebLink,
    taxId: optionalText(80),
    wifiSsid: optionalText(120),
    wifiPassword: optionalText(120),
    publishGuestWifi: z.boolean().optional(),
    mapLink: optionalWebLink,
    facebookLink: optionalWebLink,
    lineId: z.string().trim().regex(/^@?[a-zA-Z0-9._-]{1,100}$/).nullable().optional(),
    receiptHeader: optionalText(300),
    receiptFooter: optionalText(500),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, "At least one shop setting is required");

export type UpdateShopSettingsInput = z.infer<typeof updateShopSettingsSchema>;

export const updateShowcaseSettingsSchema = z.object({ showPublicPrices: z.boolean() }).strict();
export type UpdateShowcaseSettingsInput = z.infer<typeof updateShowcaseSettingsSchema>;
