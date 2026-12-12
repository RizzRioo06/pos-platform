import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type {
  MenuItem,
  MenuItemModifierAssignment,
  ModifierGroup,
  ModifierOption,
} from "../types/domain";

export interface ModifierGroupPayload {
  nameEn: string;
  nameMy?: string;
  nameTh?: string;
  isActive?: boolean;
}

export interface ModifierOptionPayload {
  nameEn?: string;
  nameMy?: string;
  nameTh?: string;
  extraPrice?: number;
  orderIndex?: number;
  isActive?: boolean;
}

export interface MenuModifierAssignmentPayload {
  modifierGroupId: string;
  minSelection?: number;
  maxSelection?: number;
  defaultModifierOptionId?: string | null;
}

export const listModifierGroups = async (includeInactive = false) => {
  const response = await api.get<ApiResponse<ModifierGroup[]>>(
    "/api/v1/modifiers",
    { params: includeInactive ? { includeInactive: true } : undefined },
  );
  return response.data.data;
};

export const createModifierGroup = async (payload: ModifierGroupPayload) => {
  const response = await api.post<ApiResponse<ModifierGroup>>(
    "/api/v1/modifiers",
    payload,
  );
  return response.data.data;
};

export const updateModifierGroup = async (
  id: string,
  payload: ModifierGroupPayload,
) => {
  const response = await api.patch<ApiResponse<ModifierGroup>>(
    `/api/v1/modifiers/${id}`,
    payload,
  );
  return response.data.data;
};

export const deleteModifierGroup = async (id: string) => {
  const response = await api.delete<ApiResponse<ModifierGroup>>(
    `/api/v1/modifiers/${id}`,
  );
  return response.data.data;
};

export const createModifierOption = async (
  groupId: string,
  payload: ModifierOptionPayload,
) => {
  const response = await api.post<ApiResponse<ModifierOption>>(
    `/api/v1/modifiers/${groupId}/options`,
    payload,
  );
  return response.data.data;
};

export const updateModifierOption = async (
  id: string,
  payload: ModifierOptionPayload,
) => {
  const response = await api.patch<ApiResponse<ModifierOption>>(
    `/api/v1/modifiers/options/${id}`,
    payload,
  );
  return response.data.data;
};

export const deleteModifierOption = async (id: string) => {
  const response = await api.delete<ApiResponse<ModifierOption>>(
    `/api/v1/modifiers/options/${id}`,
  );
  return response.data.data;
};

export const getMenuItemModifiers = async (menuItemId: string, includeInactive = false) => {
  const response = await api.get<ApiResponse<MenuItemModifierAssignment[]>>(
    `/api/v1/modifiers/menu/${menuItemId}`,
    { params: includeInactive ? { includeInactive: true } : undefined },
  );
  return response.data.data;
};

export const assignModifierGroupsToMenuItem = async (
  menuItemId: string,
  modifierGroupIds: string[],
  assignments?: MenuModifierAssignmentPayload[],
) => {
  const response = await api.put<ApiResponse<MenuItem>>(
    `/api/v1/modifiers/menu/${menuItemId}`,
    assignments?.length
      ? { assignments }
      : { modifierGroupIds },
  );
  return response.data.data;
};
