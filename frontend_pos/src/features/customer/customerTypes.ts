import { LEGACY_BOX_FEE } from "../../shared/legacyBoxFee";
import type { AddOn, LanguageCode, MenuItem, ModifierOption, RestaurantTable } from "../../types/domain";
import { API_BASE_URL } from "../../api/client";

export type CustomerOrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";

export interface CustomerCartItem {
  cartId: string;
  menuItemId: string;
  name: string;
  nameEn?: string;
  nameMy?: string;
  nameTh?: string;
  description?: string | null;
  imageUrl?: string | null;
  hasStockTracking?: boolean;
  stock?: number | null;
  basePrice: number;
  addOnTotal: number;
  modifierTotal: number;
  boxFeeEnabled?: boolean;
  boxFeeAmount?: number;
  unitPrice: number;
  quantity: number;
  note?: string;
  addOns: AddOn[];
  modifierOptions: ModifierOption[];
  addOnIds: string[];
  modifierOptionIds: string[];
}

export interface CustomerTableContext {
  tableId: string | null;
  table: RestaurantTable | null;
}

export const getLocalizedName = (
  value: { name?: string; nameEn?: string; nameMy?: string; nameTh?: string },
  language: LanguageCode,
  fallback = "",
) => {
  if (language === "TH") return value.nameTh || value.nameEn || value.nameMy || value.name || fallback;
  if (language === "MM") return value.nameMy || value.nameEn || value.nameTh || value.name || fallback;
  return value.nameEn || value.name || value.nameMy || value.nameTh || fallback;
};

export const getMenuItemName = (item: MenuItem, language: LanguageCode = "EN") =>
  getLocalizedName(item, language, "Menu item");

export const getMenuItemDescription = (item: MenuItem, language: LanguageCode = "EN") => {
  if (language === "TH") return item.descriptionTh || item.descriptionEn || item.descriptionMy || "";
  if (language === "MM") return item.descriptionMy || item.descriptionEn || item.descriptionTh || "";
  return item.descriptionEn || item.descriptionMy || item.descriptionTh || "";
};

export const resolveCustomerImageUrl = (imageUrl?: string | null) => {
  if (!imageUrl) return null;
  return imageUrl.startsWith("/") ? `${API_BASE_URL}${imageUrl}` : imageUrl;
};

export const shouldApplyBoxFee = (orderMode: CustomerOrderType) =>
  orderMode === "TAKEAWAY" || orderMode === "DELIVERY";

export const getMenuItemBoxFee = (item: Pick<MenuItem, "boxFeeEnabled" | "boxFee">) =>
  item.boxFeeEnabled ? Number(item.boxFee ?? LEGACY_BOX_FEE) : 0;

export const getCustomerLineUnitPrice = (
  item: Pick<MenuItem, "price" | "boxFeeEnabled" | "boxFee">,
  addOns: AddOn[] = [],
  modifierOptions: ModifierOption[] = [],
  orderMode: CustomerOrderType = "TAKEAWAY",
) =>
  Number(item.price) +
  addOns.reduce((sum, addOn) => sum + Number(addOn.price), 0) +
  modifierOptions.reduce((sum, option) => sum + Number(option.extraPrice ?? 0), 0) +
  (shouldApplyBoxFee(orderMode) ? getMenuItemBoxFee(item) : 0);

export const getCustomerLineTotal = (
  item: Pick<MenuItem, "price" | "boxFeeEnabled" | "boxFee">,
  quantity: number,
  addOns: AddOn[] = [],
  modifierOptions: ModifierOption[] = [],
  orderMode: CustomerOrderType = "TAKEAWAY",
) => getCustomerLineUnitPrice(item, addOns, modifierOptions, orderMode) * quantity;

export const toCartItem = (
  item: MenuItem,
  quantity: number,
  note?: string,
  addOns: AddOn[] = [],
  modifierOptions: ModifierOption[] = [],
  language: LanguageCode = "EN",
  orderMode: CustomerOrderType = "TAKEAWAY",
): CustomerCartItem => ({
  cartId: `${item.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  menuItemId: item.id,
  name: getMenuItemName(item, language),
  nameEn: item.nameEn,
  nameMy: item.nameMy,
  nameTh: item.nameTh,
  description: getMenuItemDescription(item, language),
  imageUrl: resolveCustomerImageUrl(item.imageUrl),
  hasStockTracking: item.hasStockTracking,
  stock: item.stock,
  basePrice: Number(item.price),
  addOnTotal: addOns.reduce((sum, addOn) => sum + Number(addOn.price), 0),
  modifierTotal: modifierOptions.reduce((sum, option) => sum + Number(option.extraPrice ?? 0), 0),
  boxFeeEnabled: item.boxFeeEnabled,
  boxFeeAmount: item.boxFee,
  unitPrice: getCustomerLineUnitPrice(item, addOns, modifierOptions, orderMode),
  quantity,
  note: note?.trim() || undefined,
  addOns,
  modifierOptions,
  addOnIds: addOns.map((addOn) => addOn.id),
  modifierOptionIds: modifierOptions.map((option) => option.id),
});
