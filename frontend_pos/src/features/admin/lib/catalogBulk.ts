import type { BulkInput, CatalogAction } from "../../../api/catalogBulkApi";
import { imageIssue, prepareImage } from "../../../shared/imageUpload";
import { validAmount } from "../../../shared/amounts";
import type { MenuItem } from "../../../types/domain";
import { MAX_PRODUCT_UNITS } from "../catalog";

export const defaultFilters = {
  archived: false,
  missingImage: false,
  missingBarcode: false,
  missingSku: false,
  variant: "all",
  min: "",
  max: "",
};
export type CatalogFilters = typeof defaultFilters;
export function matchesCatalog(item: MenuItem, filters: CatalogFilters) {
  return (
    (item.isActive === false) === filters.archived &&
    (!filters.missingImage || !item.imageUrl) &&
    (!filters.missingBarcode || !item.barcode) &&
    (!filters.missingSku || !item.sku) &&
    (filters.variant === "all" || Boolean(item.productCode) === (filters.variant === "variants")) &&
    (!filters.min || Number(item.price) >= Number(filters.min)) &&
    (!filters.max || Number(item.price) <= Number(filters.max))
  );
}
export const actionLabels = {
  price: "Adjust prices",
  category: "Move to category",
  availability: "Change availability",
  kitchen: "Change kitchen routing",
  track: "Enable stock tracking",
  untrack: "Disable stock tracking",
  barcodes: "Generate missing barcodes",
  images: "Upload photos by SKU",
  removeImages: "Remove photos",
  archive: "Archive",
  restore: "Restore",
} satisfies Record<CatalogAction["kind"], string>;
export interface BulkDraft {
  kind: CatalogAction["kind"];
  categoryId: string;
  direction: "increase" | "decrease";
  unit: "fixed" | "percent";
  value: string;
  enabled: boolean;
  files: File[];
}
export const maxPhotos = 20;
export const maxItems = 500;
function change(draft: BulkDraft): CatalogAction {
  const { kind, categoryId, direction, unit, enabled, value } = draft;
  switch (kind) {
    case "price":
      if (!validAmount(value) || Number(value) <= 0)
        throw Error("Enter a positive amount with up to two decimal places.");
      return { kind, direction, unit, value: Number(value) };
    case "category":
      if (!categoryId) throw Error("Choose a category.");
      return { kind, categoryId };
    case "availability":
    case "kitchen":
      return { kind, enabled };
    case "track":
      if (!/^\d+$/.test(value) || Number(value) > MAX_PRODUCT_UNITS)
        throw Error("Enter a whole opening quantity from 0 to " + MAX_PRODUCT_UNITS + ".");
      return { kind, stock: Number(value) };
    case "images":
      return { kind, names: draft.files.map((f) => f.name) };
    default:
      return { kind };
  }
}

export function hasPhotoSku(item: MenuItem): item is MenuItem & { sku: string } {
  return !!item.sku && !item.sku.includes("/");
}
export function matchPhotos(selected: MenuItem[], files: File[]) {
  if (!files.length || files.length > maxPhotos)
    throw Error("Choose 1 to " + maxPhotos + " photos.");
  const products = new Map(selected.filter(hasPhotoSku).map((i) => [i.sku.toUpperCase(), i]));
  const used = new Set<string>();
  return files.map((file) => {
    const problem = imageIssue(file);
    if (problem) throw Error(file.name + " · " + problem);
    const sku = file.name.replace(/\.(png|webp|jpe?g)$/i, "").toUpperCase();
    const item = products.get(sku);
    if (!item || sku === file.name.toUpperCase())
      throw Error(file.name + " does not match a selected SKU. Check the filename and extension.");
    if (used.has(sku)) throw Error("Choose just one photo for " + sku + ".");
    used.add(sku);
    return item;
  });
}

export async function buildBulkInput(selected: MenuItem[], draft: BulkDraft) {
  const action = change(draft);
  const targets = action.kind === "images" ? matchPhotos(selected, draft.files) : selected;
  if (!targets.length || targets.length > maxItems)
    throw Error("Select 1 to " + maxItems + " items per batch.");
  const items = targets.map(({ id, updatedAt }) => {
    if (!updatedAt) throw Error("Reload the catalog to get the latest item details.");
    return { id, updatedAt };
  });
  const input: BulkInput = { items, action };
  const files: File[] = [];
  // Limit decoded images in memory on tablets. Keep the exact files shown in review.
  if (action.kind === "images") {
    for (const file of draft.files) files.push(await prepareImage(file, "item"));
  }
  return { input, files };
}
