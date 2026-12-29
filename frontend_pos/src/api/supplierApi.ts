import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface Contact {
  name: string;
  phone: string | null;
  email: string | null;
}
export interface Supplier extends Contact {
  id: string;
  isActive: boolean;
  version: number;
}
export interface ProductReceipt {
  id: string;
  createdAt: string;
  reference: string;
  supplierName: string | null;
  itemName: string;
  sku: string | null;
  quantity: number;
  unitCost: string | null;
  totalCost: string | null;
}
const endpoint = "/api/v1/suppliers";
export async function listSuppliers() {
  return (await api.get<ApiResponse<Supplier[]>>(endpoint)).data.data;
}
export async function saveSupplier(
  contact: Contact,
  existing?: Supplier,
  isActive = existing?.isActive,
) {
  const result = existing
    ? await api.patch<ApiResponse<Supplier>>(endpoint + "/" + existing.id, {
        ...contact,
        version: existing.version,
        isActive,
      })
    : await api.post<ApiResponse<Supplier>>(endpoint, contact);
  return result.data.data;
}
export async function listProductReceipts(supplierId: string, cursor?: string) {
  return (
    await api.get<ApiResponse<{ receipts: ProductReceipt[]; nextCursor: string | null }>>(
      endpoint + "/receipts",
      { params: { supplierId: supplierId || undefined, cursor } },
    )
  ).data.data;
}
