import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type { RecipeDefinition } from "../types/domain";

export interface RecipePayload {
  menuId: string;
  ingredients: Array<{
    ingredientId: string | number;
    quantity: number;
  }>;
}

export const createRecipe = async (payload: RecipePayload) => {
  const response = await api.post<ApiResponse<RecipeDefinition>>(
    "/api/v1/recipes",
    payload,
  );
  return response.data.data;
};

export const getRecipeByMenuId = async (menuId: string) => {
  const response = await api.get<ApiResponse<RecipeDefinition>>(
    `/api/v1/recipes/${menuId}`,
  );
  return response.data.data;
};

export const updateRecipe = async (menuId: string, payload: RecipePayload) => {
  const response = await api.patch<ApiResponse<RecipeDefinition>>(
    `/api/v1/recipes/${menuId}`,
    payload,
  );
  return response.data.data;
};

export const deleteRecipe = async (menuId: string) => {
  const response = await api.delete<ApiResponse<Record<string, never>>>(
    `/api/v1/recipes/${menuId}`,
  );
  return response.data.data;
};
