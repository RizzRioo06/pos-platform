import type { CustomerMenuResponse } from "../../api/customerMenuApi";
import type { MenuItem } from "../../types/domain";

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
  const response = await fetch(`/showcase-api/${shop.id}/settings`, {
    signal,
    credentials: "omit",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Website settings unavailable");
  const result = await response.json();
  if (result?.success !== true || typeof result.data?.showPublicPrices !== "boolean")
    throw new Error("Invalid website settings");
  return result.data.showPublicPrices as boolean;
}
export type PublicShopId = "mfu" | "cm";
export interface PublicShop {
  id: PublicShopId;
  label: string;
  apiUrl: string;
  phone: string;
  facebookUrl: string;
  mapUrl: string;
  mapEmbedUrl: string;
  lineId?: string;
}

const currentShop: PublicShopId = window.location.hostname === "cm.example.invalid" ? "cm" : "mfu";

export const PUBLIC_SHOPS: PublicShop[] = [
  {
    id: "mfu",
    label: "Chiang Rai",
    apiUrl: import.meta.env.VITE_PUBLIC_MENU_MFU_API_URL || "https://api.example.invalid",
    phone: "0000000001",
    facebookUrl: "https://example.invalid/social/demo-social-mfu",
    mapUrl: "https://example.invalid/demo-map-mfu",
    mapEmbedUrl:
      "https://example.invalid/embed/demo-mfu",
    lineId: "@demo_shop_a",
  },
  {
    id: "cm",
    label: "Chiang Mai",
    apiUrl: import.meta.env.VITE_PUBLIC_MENU_CM_API_URL || "https://api2.example.invalid",
    phone: "0000000002",
    facebookUrl: "https://example.invalid/social/demo-social-cm",
    mapUrl: "https://example.invalid/demo-map-cm",
    mapEmbedUrl:
      "https://example.invalid/embed/demo-cm",
  },
];

export const getPublicShop = (id: string | null) =>
  PUBLIC_SHOPS.find((shop) => shop.id === id) ??
  PUBLIC_SHOPS.find((shop) => shop.id === currentShop)!;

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
  // Public browsing never sends a staff token, cookies, or cart/session information.
  const response = await fetch(`/showcase-api/${shop.id}/menu`, {
    signal,
    credentials: "omit",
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
