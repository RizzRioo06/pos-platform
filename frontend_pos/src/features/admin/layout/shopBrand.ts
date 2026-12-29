import { createContext, useContext } from "react";
import type { ShopPresentation } from "../../../shared/presentation";
import { presentationOf, storefrontPresets } from "../../../shared/presentation";

export type ShopBrand = ShopPresentation & { name: string; logoUrl: string | null };
// Project only brand fields, even when the update response is an admin profile.
export function brandOf(profile: ShopBrand): ShopBrand {
  return { ...presentationOf(profile), name: profile.name, logoUrl: profile.logoUrl };
}
export const ShopBrandContext = createContext<{
  brand?: ShopBrand;
  onSaved: (profile: ShopBrand) => void;
  retry: () => void;
  failed: boolean;
}>({ onSaved: () => {}, retry: () => {}, failed: false });
export const useShopBrand = () => useContext(ShopBrandContext);
export const useCatalogTerms = () =>
  storefrontPresets[useShopBrand().brand?.storefrontPreset ?? "SHOP"];
