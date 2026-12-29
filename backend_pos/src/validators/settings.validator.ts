import { money } from "./money";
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

const uploadedImage = z
  .string()
  .trim()
  .regex(
    /^\/uploads\/images\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/i,
    "Choose an uploaded PNG, JPEG, or WebP image",
  )
  .nullable()
  .optional();
const brandColor = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, "Choose a six-digit hex color")
  .nullable()
  .optional();

export const updateShopSettingsSchema = z
  .object({
    name: z.string().trim().min(1, "Shop name is required").max(120).optional(),
    logoUrl: uploadedImage,
    storefrontPreset: z.enum(["SHOP", "FOOD", "RETAIL"]).optional(),
    brandColor: brandColor,
    accentColor: brandColor,
    heroImageUrl: uploadedImage,
    heroTitle: optionalText(80),
    heroSubtitle: optionalText(80),
    heroDescription: optionalText(300),
    heroButtonLabel: optionalText(40),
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
    lineId: z
      .string()
      .trim()
      .regex(/^@?[a-zA-Z0-9._-]{1,100}$/)
      .nullable()
      .optional(),
    receiptHeader: optionalText(300),
    receiptFooter: optionalText(500),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, "At least one shop setting is required");

export type UpdateShopSettingsInput = z.infer<typeof updateShopSettingsSchema>;

export const updateShowcaseSettingsSchema = z.object({ showPublicPrices: z.boolean() }).strict();
export type UpdateShowcaseSettingsInput = z.infer<typeof updateShowcaseSettingsSchema>;

const clockTime = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use HH:mm in shop time");
export const orderingSchema = z
  .strictObject({
    version: z.number().int().nonnegative(),
    stockedProductDefault: z.boolean().optional(),
    tableOrdering: z.boolean().optional(),
    automaticKitchen: z.boolean().optional(),
    printReceiptByDefault: z.boolean().optional(),
    acceptCash: z.boolean().optional(),
    acceptPromptPay: z.boolean().optional(),
    defaultOrderType: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]),
    opensAt: clockTime,
    closesAt: clockTime,
    defaultDeliveryFee: money,
    defaultBoxFee: money,
  })
  .refine(
    (values) => values.opensAt !== values.closesAt || values.opensAt === "00:00",
    "Choose different times or select all day",
  );
export type OrderingSettings = z.infer<typeof orderingSchema>;
export const deliverySessionQuery = z.string().trim().min(1).max(80).optional();
