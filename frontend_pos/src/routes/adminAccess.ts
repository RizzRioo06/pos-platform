import type { AuthUser } from "../types/auth";

export const WAITER_ADMIN_PATHS = [
  "/admin/orders",
  "/admin/kitchen",
  "/admin/manual-order",
  "/admin/order-detail",
  "/admin/tables",
  "/admin/menu",
  "/admin/categories",
  "/admin/customizations",
];

export const getDefaultAdminPath = (role?: AuthUser["role"] | null) =>
  role === "WAITER" ? "/admin/orders" : "/admin/dashboard";

export const canAccessAdminPath = (role: AuthUser["role"] | null | undefined, path: string) => {
  if (role === "ADMIN") return true;
  if (role !== "WAITER") return false;

  return WAITER_ADMIN_PATHS.some((allowedPath) => path === allowedPath);
};
