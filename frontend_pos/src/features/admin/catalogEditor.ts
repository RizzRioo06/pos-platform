import { validAmount } from "../../shared/amounts";
import type { MenuPayload } from "../../api/menuApi";
import type { MenuItem, MenuItemDetails } from "../../types/domain";
import { MAX_PRODUCT_UNITS, catalogDraft, productInputs, stockChanges } from "./catalog";

export interface MenuFormValues {
  codes: ReturnType<typeof catalogDraft>;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  descriptionEn: string;
  descriptionMy: string;
  descriptionTh: string;
  price: string;
  boxFeeEnabled: boolean;
  boxFee: string;
  categoryId: string;
  allowAddOns: boolean;
  allowModifiers: boolean;
  hasStockTracking: boolean;
  stock: number | null;
  initialStock: number | null;
  addOnIds: string[];
  modifierGroupIds: string[];
}

export function newCatalogForm(categoryId = "", boxFee = 0): MenuFormValues {
  return {
    codes: catalogDraft(),
    nameEn: "",
    nameMy: "",
    nameTh: "",
    descriptionEn: "",
    descriptionMy: "",
    descriptionTh: "",
    categoryId,
    price: "",
    boxFeeEnabled: false,
    boxFee: String(boxFee),
    allowAddOns: false,
    allowModifiers: false,
    addOnIds: [],
    modifierGroupIds: [],
    hasStockTracking: false,
    stock: null,
    initialStock: null,
  };
}

function baseNames(source: MenuItem) {
  const suffix = variantLabel("", source.variantColor ?? "", source.variantSize ?? "");
  const baseName = (name: string) =>
    suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  return {
    nameEn: baseName(source.nameEn),
    nameMy: baseName(source.nameMy),
    nameTh: baseName(source.nameTh),
  };
}

export function editCatalogForm(item: MenuItemDetails): MenuFormValues {
  return {
    codes: catalogDraft(item),
    ...baseNames(item),
    descriptionEn: item.descriptionEn ?? "",
    descriptionMy: item.descriptionMy ?? "",
    descriptionTh: item.descriptionTh ?? "",
    price: String(item.price),
    boxFeeEnabled: item.boxFeeEnabled ?? false,
    boxFee: String(item.boxFee ?? 0),
    categoryId: item.categoryId,
    allowAddOns: item.allowAddOns ?? false,
    allowModifiers: item.allowModifiers ?? false,
    hasStockTracking: item.hasStockTracking ?? false,
    stock: item.stock ?? null,
    initialStock: item.initialStock ?? null,
    addOnIds: item.assignedAddOns?.map((entry) => entry.id) ?? [],
    modifierGroupIds:
      item.assignedModifierGroups
        ?.map((entry) => ("modifierGroup" in entry ? entry.modifierGroup : entry))
        .filter((group) => group.isActive !== false)
        .map((group) => group.id) ?? [],
  };
}

export function stockedProduct(form: MenuFormValues): MenuFormValues {
  return {
    ...form,
    codes: { ...form.codes, sendToKitchen: false },
    hasStockTracking: true,
    boxFeeEnabled: false,
  };
}

export function canAddVariant(item: MenuItem) {
  return Boolean(
    item.productCode &&
    item.sku &&
    item.hasStockTracking &&
    item.sendToKitchen === false &&
    !item.isDailyItem &&
    item.isActive !== false,
  );
}

// The API persists this suffix for printers that only understand translated names.
export function variantLabel(name: string, color: string, size: string) {
  const suffix = [color.trim(), size.trim()].filter(Boolean).join(" / ");
  const ending = suffix ? " · " + suffix : "";
  return name.trim().endsWith(ending) ? name.trim() : name.trim() + ending;
}

export function newVariantForm(source: MenuItem): MenuFormValues {
  if (!source.productCode || !canAddVariant(source))
    throw new Error("Choose a tracked retail variant with a product code.");
  // Start clean so quantities, identifiers, pictures and assignments never carry over.
  const form = stockedProduct(newCatalogForm(source.categoryId));
  return {
    ...form,
    codes: { ...form.codes, productCode: source.productCode },
    ...baseNames(source),
    price: String(source.price),
  };
}

export function catalogIssue(form: MenuFormValues, items: MenuItem[], editingId?: string) {
  if (!form.nameEn.trim()) return "English name is required";
  if (!form.categoryId) return "Select a category";
  if (!validAmount(form.price) || Number(form.price) <= 0)
    return "Enter a positive price with up to two decimal places.";
  if ((form.boxFeeEnabled || form.boxFee.trim()) && !validAmount(form.boxFee))
    return "Enter a non-negative box fee with up to two decimal places.";

  const { codes } = form;
  for (const [key, label, limit] of productInputs) {
    const value = codes[key].trim();
    if (value.length > limit) return label + " is too long.";
    if (
      value &&
      key !== "variantSize" &&
      key !== "variantColor" &&
      !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value)
    )
      return (
        label +
        " must start with a letter or digit. Use letters, digits, periods, underscores, slashes or hyphens."
      );
  }
  const product = codes.productCode.trim().toUpperCase();
  const size = codes.variantSize.trim().toLowerCase();
  const color = codes.variantColor.trim().toLowerCase();
  if (product || size || color) {
    if (!product) return "Enter a shared product code for this variant.";
    if (!size && !color) return "Enter a size or color for this variant.";
    if (!codes.sku.trim()) return "Enter a unique SKU for this variant.";
    if (!form.hasStockTracking) return "Enable stock tracking for this variant.";
  }
  if (
    form.hasStockTracking &&
    [form.stock, form.initialStock].some(
      (value) =>
        value === null || !Number.isSafeInteger(value) || value < 0 || value > MAX_PRODUCT_UNITS,
    )
  )
    return "Enter whole, non-negative quantities for current stock and restock target.";

  const identifiers = [codes.sku, codes.barcode]
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
  for (const item of items) {
    if (item.id === editingId) continue;
    if ([item.sku, item.barcode].some((id) => id && identifiers.includes(id.toUpperCase())))
      return "This SKU or barcode already belongs to " + item.nameEn + ".";
    if (
      product &&
      item.isActive !== false &&
      item.productCode?.toUpperCase() === product &&
      (item.variantSize ?? "").toLowerCase() === size &&
      (item.variantColor ?? "").toLowerCase() === color
    )
      return "This size and color already exist for " + product + ".";
  }
  return null;
}

export function menuPayload(
  formValues: MenuFormValues,
  editingItem: MenuItemDetails | null,
  uploadedUrl?: string | null,
) {
  const { codes } = formValues;
  const payload: MenuPayload = {
    ...stockChanges(formValues, editingItem),
    sku: codes.sku.trim() || null,
    barcode: codes.barcode.trim() || null,
    productCode: codes.productCode.trim() || null,
    variantColor: codes.variantColor.trim() || null,
    variantSize: codes.variantSize.trim() || null,
    sendToKitchen: codes.sendToKitchen,
    nameEn: formValues.nameEn.trim(),
    nameMy: formValues.nameMy.trim() || formValues.nameEn.trim(),
    nameTh: formValues.nameTh.trim() || formValues.nameEn.trim(),
    price: Number(formValues.price),
    boxFeeEnabled: formValues.boxFeeEnabled,
    boxFee: Number(formValues.boxFee || 0),
    categoryId: formValues.categoryId,
    allowAddOns: formValues.allowAddOns,
    allowModifiers: formValues.allowModifiers,
  };

  if (formValues.descriptionEn?.trim()) {
    payload.descriptionEn = formValues.descriptionEn;
  }
  if (formValues.descriptionMy?.trim()) {
    payload.descriptionMy = formValues.descriptionMy;
  }
  if (formValues.descriptionTh?.trim()) {
    payload.descriptionTh = formValues.descriptionTh;
  }
  if (uploadedUrl) {
    payload.imageUrl = uploadedUrl;
  }

  return payload;
}
