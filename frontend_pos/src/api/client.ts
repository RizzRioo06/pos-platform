import axios, { type AxiosError } from "axios";
import { deployment } from "../config/runtime";

export const API_BASE_URL = deployment.apiUrl;
export const SOCKET_BASE_URL = deployment.socketUrl;

export const AUTH_TOKEN_KEY = `pos.${deployment.id}.authToken`;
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
