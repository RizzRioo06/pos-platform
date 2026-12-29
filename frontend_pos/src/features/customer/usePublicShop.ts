import { useBrandIdentity } from "../../shared/useBrandIdentity";
import { presentationOf } from "../../shared/presentation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { shopLogoUrl } from "../../shared/shopProfile";
import {
  getPublicShop,
  ORDERING_SHOP,
  PUBLIC_SHOPS,
  publicRequestCredentials,
  type PublicShop,
} from "./publicMenu";

const link = (value: unknown) => {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
};

export async function loadPublicShop(shop: PublicShop, signal: AbortSignal): Promise<PublicShop> {
  const response = await fetch(`${shop.apiUrl}/api/v1/settings/shop`, {
    signal,
    credentials: publicRequestCredentials(shop),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Shop profile unavailable");
  const payload = await response.json();
  if (!payload.success || typeof payload.data?.name !== "string" || !payload.data.name.trim())
    throw new Error("Invalid shop profile");
  const data = payload.data;
  const text = (key: string) => (typeof data[key] === "string" ? data[key].trim() : "");
  const address = text("address");
  return {
    ...shop,
    // Older catalogue APIs predate presets and serve restaurant menus.
    ...presentationOf({ ...data, storefrontPreset: data.storefrontPreset ?? "FOOD" }),
    heroImageUrl: shopLogoUrl(data.heroImageUrl, shop.apiUrl),
    name: data.name.trim(),
    logoUrl: shopLogoUrl(data.logoUrl, shop.apiUrl),
    address,
    phone: text("phone"),
    email: text("email"),
    websiteUrl: link(data.websiteUrl),
    facebookUrl: link(data.facebookLink),
    mapUrl: link(data.mapLink),
    lineId: /^@?[a-zA-Z0-9._-]{1,100}$/.test(text("lineId")) ? text("lineId") : undefined,
    mapEmbedUrl: address
      ? `https://maps.google.com/maps?q=${encodeURIComponent(address)}&output=embed`
      : "",
  };
}

function useProfiles(shops: PublicShop[]) {
  const [profiles, setProfiles] = useState<{ source: PublicShop[]; rows: PublicShop[] } | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    void Promise.all(shops.map((shop) => loadPublicShop(shop, controller.signal).catch(() => shop)))
      .then((rows) => {
        if (active) setProfiles({ source: shops, rows });
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [shops]);
  return profiles?.source === shops ? profiles.rows : shops;
}

export const usePublicShops = () => useProfiles(PUBLIC_SHOPS);
export function usePublicShop(shop = getPublicShop(null)) {
  const shops = useMemo(() => [shop], [shop]);
  const profile = useProfiles(shops)[0]!;
  useBrandIdentity(profile);
  return profile;
}
export const OrderingShopContext = createContext(ORDERING_SHOP);
export const useOrderingShop = () => useContext(OrderingShopContext);
