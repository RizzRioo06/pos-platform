import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { Category, MenuItem } from "../types/domain";

export interface CustomerMenuResponse {
  categories: Category[];
  items: MenuItem[];
  dailySpecialIds: string[];
}

export const getCustomerMenu = async () => {
  const response = await api.get<ApiResponse<CustomerMenuResponse>>("/api/v1/customer/menu");
  return response.data.data;
};
