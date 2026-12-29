import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface CustomerContact {
  name: string;
  phone: string | null;
  email: string | null;
}
export interface CustomerProfile extends CustomerContact {
  id: string;
  version: number;
  isActive: boolean;
}
export type CustomerRef = Pick<CustomerProfile, "id" | "version">;
export const customerRef = ({ id, version }: CustomerProfile): CustomerRef => ({ id, version });
export interface CustomerLink {
  id: string;
  customer: CustomerProfile;
}
export interface CustomerResults {
  customers: CustomerProfile[];
  nextCursor: string | null;
}
export interface CustomerHistory {
  customer: CustomerProfile;
  summary: { orders: number; gross: string; lastPurchase: string | null };
  purchases: {
    id: string;
    orderNumber: string;
    orderType: string;
    purchasedAt: string;
    total: string;
    discount: string;
    refund: string;
    sharedRefund: boolean;
    items: {
      name: string;
      sku: string | null;
      quantity: number;
      total: string;
      returns: { quantity: number; replacementSku: string | null }[];
    }[];
  }[];
  nextCursor: string | null;
}
const base = "/api/v1/customers";
export async function searchCustomers(search: string, archived: boolean, cursor?: string) {
  return (
    await api.post<ApiResponse<CustomerResults>>(base + "/search", { search, archived, cursor })
  ).data.data;
}
export async function saveCustomer(
  contact: CustomerContact,
  existing?: CustomerProfile,
  isActive = true,
) {
  const response = existing
    ? await api.patch<ApiResponse<CustomerProfile>>(base + "/" + existing.id, {
        ...contact,
        version: existing.version,
        isActive,
      })
    : await api.post<ApiResponse<CustomerProfile>>(base, contact);
  return response.data.data;
}
export async function getHistory(id: string, cursor?: string) {
  return (await api.get<ApiResponse<CustomerHistory>>(base + "/" + id, { params: { cursor } })).data
    .data;
}
export async function getOrderCustomer(orderId: string) {
  return (await api.get<ApiResponse<CustomerLink | null>>(base + "/orders/" + orderId)).data.data;
}
export async function assignCustomer(
  orderId: string,
  expectedLinkId: string | null,
  customer: CustomerProfile | null,
) {
  return (
    await api.put<ApiResponse<CustomerLink | null>>(base + "/orders/" + orderId, {
      expectedLinkId,
      customer: customer && customerRef(customer),
    })
  ).data.data;
}
