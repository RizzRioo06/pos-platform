import type { AdminShopSettings, UpdateShopSettingsPayload } from "../api/settingsApi";

export const SHOP_TEXT_FIELDS = [
  "name",
  "logoUrl",
  "address",
  "phone",
  "email",
  "websiteUrl",
  "taxId",
  "mapLink",
  "facebookLink",
  "lineId",
  "wifiSsid",
  "wifiPassword",
  "receiptHeader",
  "receiptFooter",
] as const;
export type ShopTextField = (typeof SHOP_TEXT_FIELDS)[number];
export type ShopProfileForm = Record<ShopTextField, string> & { publishGuestWifi: boolean };

export const shopProfileForm = (settings: AdminShopSettings): ShopProfileForm => ({
  ...(Object.fromEntries(SHOP_TEXT_FIELDS.map((key) => [key, settings[key] ?? ""])) as Record<
    ShopTextField,
    string
  >),
  publishGuestWifi: settings.publishGuestWifi,
});

// Send only edited fields so a profile save cannot reset unrelated preferences.
export const shopProfileChanges = (
  form: ShopProfileForm,
  original: ShopProfileForm,
): UpdateShopSettingsPayload => {
  const patch: Record<string, string | boolean | null> = {};
  for (const key of SHOP_TEXT_FIELDS) {
    if (form[key].trim() !== original[key].trim())
      patch[key] = key === "name" ? form[key].trim() : form[key].trim() || null;
  }
  if (form.publishGuestWifi !== original.publishGuestWifi)
    patch.publishGuestWifi = form.publishGuestWifi;
  return patch;
};

export const shopLogoUrl = (logo: string | null | undefined, apiOrigin: string) =>
  logo && /^\/uploads\/images\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(logo)
    ? `${apiOrigin.replace(/\/+$/, "")}${logo}`
    : null;
