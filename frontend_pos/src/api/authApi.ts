import { api } from "./client";
import type { ApiResponse } from "../types/api";
import type {
  AuthUser,
  ChangePasswordPayload,
  CreateWaiterPayload,
  LoginPayload,
  UpdateProfilePayload,
} from "../types/auth";

interface LoginResponse {
  token: string;
  user: AuthUser;
}

export const login = async (payload: LoginPayload) => {
  const response = await api.post<ApiResponse<LoginResponse>>(
    "/api/v1/auth/login",
    payload,
  );
  return response.data.data;
};

export const getMe = async () => {
  const response = await api.get<ApiResponse<AuthUser>>("/api/v1/auth/me");
  return response.data.data;
};

export const logout = async () => {
  const response = await api.post<ApiResponse<Record<string, never>>>(
    "/api/v1/auth/logout",
  );
  return response.data.data;
};

export const changePassword = async (payload: ChangePasswordPayload) => {
  const response = await api.patch<ApiResponse<Record<string, never>>>(
    "/api/v1/auth/change-password",
    payload,
  );
  return response.data.data;
};

export const updateProfile = async (payload: UpdateProfilePayload) => {
  const response = await api.patch<ApiResponse<AuthUser>>("/api/v1/auth/profile", payload);
  return response.data.data;
};

export const createWaiter = async (payload: CreateWaiterPayload) => {
  const response = await api.post<ApiResponse<AuthUser>>("/api/v1/auth/waiters", payload);
  return response.data.data;
};
