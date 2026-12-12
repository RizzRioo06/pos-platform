import axios, { type AxiosError } from "axios";

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
const configuredSocketUrl = import.meta.env.VITE_SOCKET_URL?.trim();

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

const resolveBackendUrl = (explicitUrl?: string) => {
  if (explicitUrl) {
    return trimTrailingSlash(explicitUrl);
  }

  if (import.meta.env.DEV) {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }

  return trimTrailingSlash(window.location.origin);
};

export const API_BASE_URL = resolveBackendUrl(configuredApiBaseUrl);
export const SOCKET_BASE_URL = resolveBackendUrl(configuredSocketUrl || configuredApiBaseUrl);

export const AUTH_TOKEN_KEY = "pos_auth_token";
const tokenStorage = () =>
  import.meta.env.VITE_LOCAL_POS_ANDROID === "true" ? sessionStorage : localStorage;

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = tokenStorage().getItem(AUTH_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let unauthorizedHandler: (() => void) | null = null;

export const setUnauthorizedHandler = (handler: (() => void) | null) => {
  unauthorizedHandler = handler;
};

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401 && unauthorizedHandler) {
      unauthorizedHandler();
    }
    return Promise.reject(error);
  },
);

export const authStorage = {
  getToken: () => tokenStorage().getItem(AUTH_TOKEN_KEY),
  setToken: (token: string) => tokenStorage().setItem(AUTH_TOKEN_KEY, token),
  clearToken: () => tokenStorage().removeItem(AUTH_TOKEN_KEY),
};
