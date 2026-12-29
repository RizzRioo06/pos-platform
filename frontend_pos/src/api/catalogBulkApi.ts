import type { ApiResponse } from "../types/api";
import { api } from "./client";

export type CatalogAction =
  | { kind: "price"; direction: "increase" | "decrease"; unit: "fixed" | "percent"; value: number }
  | { kind: "availability" | "kitchen"; enabled: boolean }
  | { kind: "track"; stock: number }
  | { kind: "category"; categoryId: string }
  | { kind: "images"; names: string[] }
  | { kind: "barcodes" | "removeImages" | "archive" | "restore" | "untrack" };
export type BulkInput = { action: CatalogAction; items: { id: string; updatedAt: string }[] };
export type BulkPlan = {
  rows: {
    id: string;
    name: string;
    sku: string | null;
    before: string;
    after: string;
    issue: string | null;
    changed: boolean;
  }[];
  changed: number;
  preview: { id: string; proof: string; expiresAt: number; version: string } | null;
};
type Result = { duplicate: boolean; count: number };
const root = "/api/v1/catalog/bulk";
export async function previewBulk(input: BulkInput) {
  return (await api.post<ApiResponse<BulkPlan>>(root + "/preview", input)).data.data;
}
export async function applyBulk(
  input: BulkInput,
  preview: NonNullable<BulkPlan["preview"]>,
  files: File[],
) {
  const review = { input, preview };
  if (!files.length)
    return (await api.post<ApiResponse<Result>>(root + "/apply", review)).data.data;
  const form = new FormData();
  form.append("review", JSON.stringify(review));
  for (const file of files) form.append("images", file);
  return (
    await api.post<ApiResponse<Result>>(root + "/apply", form, {
      headers: { "Content-Type": "multipart/form-data" },
    })
  ).data.data;
}
