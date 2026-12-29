import { prisma } from "../config/prisma";
import type { ShopSettings } from "@prisma/client";
import { DEFAULT_SHOP_PROFILE } from "../config/shopDefaults";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import type {
  UpdateShopSettingsInput,
  UpdateShowcaseSettingsInput,
} from "../validators/settings.validator";

const SHOP_SETTINGS_ID = DEFAULT_SHOP_PROFILE.id;

const publicFields = {
  id: true,
  name: true,
  logoUrl: true,
  storefrontPreset: true,
  brandColor: true,
  accentColor: true,
  heroImageUrl: true,
  heroTitle: true,
  heroSubtitle: true,
  heroDescription: true,
  heroButtonLabel: true,
  address: true,
  phone: true,
  email: true,
  websiteUrl: true,
  mapLink: true,
  facebookLink: true,
  lineId: true,
  showPublicPrices: true,
} as const;
const receiptFields = {
  name: true,
  logoUrl: true,
  address: true,
  phone: true,
  email: true,
  websiteUrl: true,
  taxId: true,
  receiptHeader: true,
  receiptFooter: true,
} as const;
const adminFields = {
  ...publicFields,
  taxId: true,
  wifiSsid: true,
  wifiPassword: true,
  publishGuestWifi: true,
  receiptHeader: true,
  receiptFooter: true,
} as const;

const selectDefaults = <T extends Record<string, boolean>>(fields: T) =>
  Object.fromEntries(
    Object.keys(fields).map((key) => [
      key,
      DEFAULT_SHOP_PROFILE[key as keyof typeof DEFAULT_SHOP_PROFILE],
    ]),
  ) as Pick<ShopSettings, Extract<keyof T, keyof ShopSettings>>;

// Public reads never create a row and never return the full administrative record.
export const getShopSettings = async () => {
  const row = await prisma.shopSettings.findUnique({
    where: { id: SHOP_SETTINGS_ID },
    select: { ...publicFields, publishGuestWifi: true, wifiSsid: true, wifiPassword: true },
  });
  const { publishGuestWifi, wifiSsid, wifiPassword, ...profile } = row ?? DEFAULT_SHOP_PROFILE;
  // Explicit projection also protects fallback objects when no row exists yet.
  const visible = Object.fromEntries(
    Object.keys(publicFields).map((key) => [key, profile[key as keyof typeof profile]]),
  ) as Pick<ShopSettings, keyof typeof publicFields>;
  return {
    ...visible,
    guestWifi: publishGuestWifi && wifiSsid ? { ssid: wifiSsid, password: wifiPassword } : null,
  };
};

export const getAdminShopSettings = async () => {
  return (
    (await prisma.shopSettings.findUnique({
      where: { id: SHOP_SETTINGS_ID },
      select: adminFields,
    })) ?? selectDefaults(adminFields)
  );
};

export const getReceiptProfile = async () => {
  const profile =
    (await prisma.shopSettings.findUnique({
      where: { id: SHOP_SETTINGS_ID },
      select: receiptFields,
    })) ?? selectDefaults(receiptFields);
  return { ...profile, ...(env.DEMO_MODE ? { isDemo: true } : {}) };
};

export const getShowcaseSettings = async () => {
  return (
    (await prisma.shopSettings.findUnique({
      where: { id: SHOP_SETTINGS_ID },
      select: { showPublicPrices: true },
    })) ?? { showPublicPrices: true }
  );
};

// Never include potentially sensitive update arguments in a database error log.
const writeSettings = async <T>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error(JSON.stringify({ event: "shop_settings_write_failed" }));
    throw new ApiError(500, "Unable to save shop settings");
  }
};

export const updateShowcaseSettings = async (input: UpdateShowcaseSettingsInput) =>
  writeSettings(() =>
    prisma.shopSettings.upsert({
      where: { id: SHOP_SETTINGS_ID },
      update: { showPublicPrices: input.showPublicPrices },
      create: {
        id: SHOP_SETTINGS_ID,
        name: DEFAULT_SHOP_PROFILE.name,
        showPublicPrices: input.showPublicPrices,
      },
      select: { showPublicPrices: true },
    }),
  );

export const updateShopSettings = async (input: UpdateShopSettingsInput) => {
  // Omitted keys are preserved. Null/empty optional strings explicitly clear a field.
  const data = Object.fromEntries(
    Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, typeof value === "string" ? value.trim() || null : value]),
  ) as { [K in keyof UpdateShopSettingsInput]?: Exclude<UpdateShopSettingsInput[K], undefined> };
  if (input.publishGuestWifi !== undefined || input.wifiSsid !== undefined) {
    const current = await prisma.shopSettings.findUnique({
      where: { id: SHOP_SETTINGS_ID },
      select: { publishGuestWifi: true, wifiSsid: true },
    });
    if (
      (input.publishGuestWifi ?? current?.publishGuestWifi ?? false) &&
      !(data.wifiSsid === undefined ? current?.wifiSsid : data.wifiSsid)?.trim()
    ) {
      throw new ApiError(400, "Enter a guest Wi-Fi network name before sharing it with customers");
    }
    // PostgreSQL checks an upsert's candidate INSERT before resolving a conflict.
    // Update an existing Wi-Fi profile directly so a flag-only PATCH is checked
    // against its saved SSID, rather than an empty candidate INSERT.
    if (current)
      return writeSettings(() =>
        prisma.shopSettings.update({
          where: { id: SHOP_SETTINGS_ID },
          data,
          select: adminFields,
        }),
      );
  }
  return writeSettings(() =>
    prisma.shopSettings.upsert({
      where: { id: SHOP_SETTINGS_ID },
      update: data,
      create: { ...data, id: SHOP_SETTINGS_ID, name: data.name ?? DEFAULT_SHOP_PROFILE.name },
      select: adminFields,
    }),
  );
};
