import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { Expense } from "../types/domain";

export interface ExpensePayload {
  title: string;
  amount: number;
  notes?: string | null;
  expense_date: string;
  type?: "OTHER";
}

export const listExpenses = async (filters?: {
  type?: "INVENTORY" | "OTHER";
  date?: string;
}) => {
  const response = await api.get<ApiResponse<Expense[]>>("/api/v1/expenses", {
    params: filters,
  });
  return response.data.data;
};

export const createExpense = async (payload: ExpensePayload) => {
  const response = await api.post<ApiResponse<Expense>>(
    "/api/v1/expenses",
    payload,
  );
  return response.data.data;
};

export const updateExpense = async (id: string | number, payload: ExpensePayload) => {
  const response = await api.patch<ApiResponse<Expense>>(
    `/api/v1/expenses/${id}`,
    payload,
  );
  return response.data.data;
};

export const correctInventoryExpense = async (
  id: string | number,
  payload: { quantity: number; amount: number; notes?: string | null; expense_date: string },
) => {
  const response = await api.patch<ApiResponse<Expense>>(
    `/api/v1/expenses/${id}/correct-restock`,
    payload,
  );
  return response.data.data;
};

export const deleteExpense = async (id: string | number) => {
  const response = await api.delete<ApiResponse<Expense>>(
    `/api/v1/expenses/${id}`,
  );
  return response.data.data;
};

export const listExpensesByDate = async (date: string) => {
  const response = await api.get<ApiResponse<Expense[]>>(
    `/api/v1/expenses/date/${date}`,
  );
  return response.data.data;
};
