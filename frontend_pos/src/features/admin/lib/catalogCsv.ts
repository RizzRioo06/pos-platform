import type { CatalogFormat, CatalogPreview } from "../../../api/catalogCsvApi";
import type { TrackedProduct } from "../../../api/productStockApi";
import type { MenuItem } from "../../../types/domain";
import { encodeCsv, type Cell } from "../../../utils/csv";
import { productStatus, suggestedUnits } from "./productStock";

export function catalogCsv(format: CatalogFormat, items: MenuItem[] = []) {
  const rows = items.map((item) => {
    const fields: Record<string, Cell> = {
      category: item.category?.nameEn ?? null,
      nameEn: item.nameEn,
      price: Number(item.price),
      sendToKitchen: String(item.sendToKitchen ?? true),
      sku: item.sku ?? null,
      barcode: item.barcode ?? null,
      productCode: item.productCode ?? null,
      variantSize: item.variantSize ?? null,
      variantColor: item.variantColor ?? null,
      stock: item.hasStockTracking ? (item.stock ?? null) : null,
      initialStock: item.hasStockTracking ? (item.initialStock ?? null) : null,
      isAvailable: String(item.isAvailable),
      boxFee: item.boxFeeEnabled ? Number(item.boxFee ?? 0) : null,
      nameMy: item.nameMy,
      nameTh: item.nameTh,
      descriptionEn: item.descriptionEn ?? null,
      descriptionMy: item.descriptionMy ?? null,
      descriptionTh: item.descriptionTh ?? null,
    };
    return format.columns.map((name) => {
      if (!Object.hasOwn(fields, name))
        throw new Error("Update the app to export this catalog format.");
      return fields[name];
    });
  });
  return encodeCsv([format.columns, ...rows]);
}

export function inventoryCsv(products: TrackedProduct[]) {
  return encodeCsv([
    [
      "category",
      "nameEn",
      "sku",
      "barcode",
      "stock",
      "initialStock",
      "onOrder",
      "suggestedUnits",
      "status",
      "isAvailable",
      "updatedAt",
    ],
    ...products.map((item) => [
      item.category.nameEn,
      item.nameEn,
      item.sku,
      item.barcode,
      item.stock,
      item.initialStock,
      item.onOrder,
      suggestedUnits(item),
      productStatus(item),
      String(item.isAvailable),
      item.updatedAt,
    ]),
  ]);
}

export function issuesCsv(issues: CatalogPreview["issues"]) {
  return encodeCsv([
    ["line", "errors"],
    ...issues.map(({ line, errors }) => [line, errors.join(" • ")]),
  ]);
}

export async function readCatalogFile(file: File, format: CatalogFormat) {
  if (!file.size || file.size > format.maxBytes)
    throw new Error("Choose a non-empty CSV up to " + format.maxBytes / 1024 + " KiB.");
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Save the file as UTF-8 CSV and choose it again.");
  }
}
