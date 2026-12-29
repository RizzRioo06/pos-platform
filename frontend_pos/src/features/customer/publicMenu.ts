import type { ShopPresentation } from "../../shared/presentation";
import type { CustomerMenuResponse } from "../../api/customerMenuApi";
import type { MenuItem } from "../../types/domain";
import { deployment } from "../../config/runtime";

// Protected demo gateways need their host-only cookie. Normal public shops remain credential-free.
export const publicRequestCredentials = (shop: { apiUrl: string }): RequestCredentials =>
  (deployment.workspaceId || deployment.hostedDemo) && shop.apiUrl === deployment.apiUrl
    ? "same-origin"
    : "omit";

export const PUBLIC_MENU_ENABLED = import.meta.env.VITE_PUBLIC_MENU_PREVIEW !== "false";

export type PublicMenuLanguage = "en" | "my" | "th";

export const isPublicMenuLanguage = (value: unknown): value is PublicMenuLanguage =>
  value === "en" || value === "my" || value === "th";

const localize = (
  language: PublicMenuLanguage,
  values: Record<PublicMenuLanguage, string | null | undefined>,
  fallback: string,
) => {
  const translation = values[language]?.trim();
  return translation
    ? { text: translation, lang: language }
    : { text: values.en?.trim() || fallback, lang: "en" as const };
};

export const publicDishName = (
  item: Pick<MenuItem, "nameEn" | "nameMy" | "nameTh">,
  language: PublicMenuLanguage,
  fallback = "Dish",
) => localize(language, { en: item.nameEn, my: item.nameMy, th: item.nameTh }, fallback);

export const publicDishDescription = (item: MenuItem, language: PublicMenuLanguage) =>
  localize(
    language,
    { en: item.descriptionEn, my: item.descriptionMy, th: item.descriptionTh },
    "",
  );

export async function loadPublicPriceVisibility(shop: PublicShop, signal: AbortSignal) {
  const response = await fetch(`${shop.apiUrl}/api/v1/settings/showcase`, {
    signal,
    credentials: publicRequestCredentials(shop),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Website settings unavailable");
  const result = await response.json();
  if (result?.success !== true || typeof result.data?.showPublicPrices !== "boolean")
    throw new Error("Invalid website settings");
  return result.data.showPublicPrices as boolean;
}
export type PublicShopId = string;
export interface PublicShop extends Partial<ShopPresentation> {
  id: PublicShopId;
  label: string;
  apiUrl: string;
  name: string;
  logoUrl: string | null;
  address: string;
  phone: string;
  email: string;
  websiteUrl: string;
  facebookUrl: string;
  mapUrl: string;
  mapEmbedUrl: string;
  lineId?: string;
}
export const emptyShop = (entry: { id: string; label: string; apiUrl: string }): PublicShop => ({
  ...entry,
  name: "Your shop",
  logoUrl: null,
  address: "",
  phone: "",
  email: "",
  websiteUrl: "",
  facebookUrl: "",
  mapUrl: "",
  mapEmbedUrl: "",
});
export const PUBLIC_SHOPS = deployment.catalogue.map(emptyShop);
export const ORDERING_SHOP = emptyShop({
  id: deployment.id,
  label: "Our shop",
  apiUrl: deployment.apiUrl,
});
export const getPublicShop = (id: string | null) =>
  PUBLIC_SHOPS.find((shop) => shop.id === id) ??
  PUBLIC_SHOPS.find((shop) => shop.id === deployment.defaultShop)!;

export const publicMenuImageUrl = (imageUrl: string | null | undefined, shop: PublicShop) => {
  if (!imageUrl) return undefined;
  try {
    const url = new URL(imageUrl, `${shop.apiUrl.replace(/\/+$/, "")}/`);
    return ["http:", "https:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
};

export const loadPublicMenu = async (
  shop: PublicShop,
  signal: AbortSignal,
): Promise<CustomerMenuResponse> => {
  // No staff token or cart/session information; only the private visitor gateway receives its cookie.
  const response = await fetch(`${shop.apiUrl}/api/v1/menu`, {
    signal,
    credentials: publicRequestCredentials(shop),
  });
  if (!response.ok) throw new Error("Menu unavailable");
  const payload = await response.json();
  if (!payload.success || !Array.isArray(payload.data)) {
    throw new Error("Invalid menu response");
  }
  // The showcase uses the full public catalogue, not the daily ordering selection.
  const items: CustomerMenuResponse["items"] = payload.data.filter(
    (item: CustomerMenuResponse["items"][number]) =>
      item.isActive !== false && item.category?.isActive !== false,
  );
  const categories = [
    ...new Map(
      items.flatMap((item) => (item.category ? [[item.category.id, item.category] as const] : [])),
    ).values(),
  ];
  return { items, categories, dailySpecialIds: [] };
};
