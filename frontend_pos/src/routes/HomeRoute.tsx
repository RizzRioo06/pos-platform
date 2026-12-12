import { lazy } from "react";
import { Navigate, useLocation } from "react-router-dom";

const RestaurantHomePage = lazy(() =>
  import("../features/customer/pages/RestaurantHomePage").then((module) => ({
    default: module.RestaurantHomePage,
  })),
);

export function HomeRoute({ isAdminHost }: { isAdminHost: boolean }) {
  const { search } = useLocation();

  if (isAdminHost) return <Navigate to="/admin" replace />;
  // Also preserve table context for older QR links pointing at the domain root.
  if (new URLSearchParams(search).get("tableId")) {
    return <Navigate to={`/waiter${search}`} replace />;
  }
  return <RestaurantHomePage />;
}
