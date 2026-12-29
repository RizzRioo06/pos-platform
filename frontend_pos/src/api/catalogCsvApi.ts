import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface CatalogFormat {
  columns: string[];
  required: string[];
  maxRows: number;
  maxBytes: number;
}
export interface CatalogUpload {
  csv: string;
  createCategories: boolean;
}
interface PreviewToken {
  id: string;
  expiresAt: number;
  version: string;
  proof: string;
}
export interface CatalogPreview {
  total: number;
  newCategories: string[];
  issues: { line: number; errors: string[] }[];
  rows: {
    line: number;
    category: string;
    name: string;
    price: number;
    sku: string | null;
    barcode: string | null;
    productCode: string | null;
    stock: number | null;
    initialStock: number | null;
    isAvailable: boolean;
    sendToKitchen: boolean;
    boxFee: number | null;
  }[];
  preview: PreviewToken | null;
}
export interface CatalogResult {
  duplicate: boolean;
  summary: { items: number; tracked: number; categories: number };
}

const root = "/api/v1/catalog/csv";
export const getCatalogFormat = async () =>
  (await api.get<ApiResponse<CatalogFormat>>(root)).data.data;
export const previewCatalog = async (input: CatalogUpload) =>
  (await api.post<ApiResponse<CatalogPreview>>(root + "/preview", input)).data.data;
export const importCatalog = async (input: CatalogUpload, preview: PreviewToken) =>
  (await api.post<ApiResponse<CatalogResult>>(root + "/import", { ...input, preview })).data.data;
