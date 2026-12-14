import { create } from "zustand";
import type {
  AuthUser,
  ChangePasswordPayload,
  LoginPayload,
  UpdateProfilePayload,
} from "../types/auth";
import * as authApi from "../api/authApi";
import { authStorage } from "../api/client";

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  status: "idle" | "loading" | "authenticated" | "unauthenticated";
  login: (payload: LoginPayload) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (payload: ChangePasswordPayload) => Promise<void>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<void>;
  bootstrap: () => Promise<void>;
  clearAuth: () => void;
}

const getInitialToken = () => authStorage.getToken();

export const useAuthStore = create<AuthState>((set, get) => ({
  token: getInitialToken(),
  user: null,
  status: getInitialToken() ? "loading" : "unauthenticated",
  login: async (payload) => {
    const data = await authApi.login(payload);
    authStorage.setToken(data.token);
    set({ token: data.token, user: data.user, status: "authenticated" });
  },
  logout: async () => {
    try {
      await authApi.logout();
    } finally {
      authStorage.clearToken();
      set({ token: null, user: null, status: "unauthenticated" });
    }
  },
  changePassword: async (payload) => {
    await authApi.changePassword(payload);
  },
  updateProfile: async (payload) => {
    const user = await authApi.updateProfile(payload);
    set({ user });
  },
  bootstrap: async () => {
    const token = get().token;
    if (!token) {
      set({ status: "unauthenticated", user: null });
      return;
    }

    set({ status: "loading" });
    try {
      const user = await authApi.getMe();
      set({ user, status: "authenticated" });
    } catch {
      authStorage.clearToken();
      set({ token: null, user: null, status: "unauthenticated" });
    }
  },
  clearAuth: () => {
    authStorage.clearToken();
    set({ token: null, user: null, status: "unauthenticated" });
  },
}));
