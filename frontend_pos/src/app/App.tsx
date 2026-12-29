import { OrderingLayout } from "../features/customer/OrderingLayout";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { lazy, Suspense, useEffect, useRef } from "react";
import type { ReactElement } from "react";
import { Toaster } from "react-hot-toast";
import { CustomerCartProvider } from "../features/customer/CustomerCartContext.tsx";
import { CustomerOrderStatusListener } from "../features/customer/components/CustomerOrderStatusListener.tsx";
import { RequireAuth } from "../routes/RequireAuth.tsx";
import { HomeRoute } from "../routes/HomeRoute";
import { PUBLIC_MENU_ENABLED } from "../features/customer/publicMenu";
import { getDefaultAdminPath } from "../routes/adminAccess";
import { setUnauthorizedHandler } from "../api/client";
import { useAuthStore } from "../stores/authStore";
import { deployment } from "../config/runtime";

const AdminLayout = lazy(() =>
  import("../features/admin/layout/AdminLayout.tsx").then((module) => ({
    default: module.AdminLayout,
  })),
);
const CustomerCartPage = lazy(() =>
  import("../features/customer/pages/CustomerCartPage.tsx").then((module) => ({
    default: module.CustomerCartPage,
  })),
);
const CustomerCheckoutPage = lazy(() =>
  import("../features/customer/pages/CustomerCheckoutPage.tsx").then((module) => ({
    default: module.CustomerCheckoutPage,
  })),
);
const CustomerMenuDetailPage = lazy(() =>
  import("../features/customer/pages/CustomerMenuDetailPage.tsx").then((module) => ({
    default: module.CustomerMenuDetailPage,
  })),
);
const CustomerMenuPage = lazy(() =>
  import("../features/customer/pages/CustomerMenuPage.tsx").then((module) => ({
    default: module.CustomerMenuPage,
  })),
);
const CustomerOrderModePage = lazy(() =>
  import("../features/customer/pages/CustomerOrderModePage.tsx").then((module) => ({
    default: module.CustomerOrderModePage,
  })),
);
const PublicMenuPage = lazy(() =>
  import("../features/customer/pages/PublicMenuPage").then((module) => ({
    default: module.PublicMenuPage,
  })),
);
const PublicLegalPage = lazy(() =>
  import("../features/customer/pages/PublicLegalPage").then((module) => ({
    default: module.PublicLegalPage,
  })),
);
const CustomerMorePage = lazy(() =>
  import("../features/customer/pages/CustomerMorePage.tsx").then((module) => ({
    default: module.CustomerMorePage,
  })),
);
const CustomerOrderSuccessPage = lazy(() =>
  import("../features/customer/pages/CustomerOrderSuccessPage.tsx").then((module) => ({
    default: module.CustomerOrderSuccessPage,
  })),
);
const CustomerOrdersPage = lazy(() =>
  import("../features/customer/pages/CustomerOrdersPage.tsx").then((module) => ({
    default: module.CustomerOrdersPage,
  })),
);
const CustomizationsPage = lazy(() =>
  import("../features/admin/pages/CustomizationsPage.tsx").then((module) => ({
    default: module.CustomizationsPage,
  })),
);
const CategoriesPage = lazy(() =>
  import("../features/admin/pages/CategoriesPage.tsx").then((module) => ({
    default: module.CategoriesPage,
  })),
);
const DashboardPage = lazy(() =>
  import("../features/admin/pages/DashboardPage.tsx").then((module) => ({
    default: module.DashboardPage,
  })),
);
const ExpensesPage = lazy(() =>
  import("../features/admin/pages/ExpensesPage.tsx").then((module) => ({
    default: module.ExpensesPage,
  })),
);
const CashShiftsPage = lazy(() => import("../features/admin/pages/CashShiftsPage.tsx"));
const CustomersPage = lazy(() =>
  import("../features/admin/pages/CustomersPage.tsx").then(({ CustomersPage }) => ({
    default: CustomersPage,
  })),
);
const StaffActivityPage = lazy(() =>
  import("../features/admin/pages/StaffActivityPage.tsx").then(({ StaffActivityPage }) => ({
    default: StaffActivityPage,
  })),
);
const ProductStockPage = lazy(() => import("../features/admin/pages/ProductStockPage.tsx"));
const PurchaseOrdersPage = lazy(() => import("../features/admin/pages/PurchaseOrdersPage.tsx"));
const SuppliersPage = lazy(() => import("../features/admin/pages/SuppliersPage.tsx"));
const InventoryPage = lazy(() =>
  import("../features/admin/pages/InventoryPage.tsx").then((module) => ({
    default: module.InventoryPage,
  })),
);
const InventoryFifoPage = lazy(() =>
  import("../features/admin/pages/InventoryFifoPage.tsx").then((module) => ({
    default: module.InventoryFifoPage,
  })),
);
const LoginPage = lazy(() =>
  import("../features/admin/pages/LoginPage.tsx").then((module) => ({
    default: module.LoginPage,
  })),
);
const MenuPage = lazy(() =>
  import("../features/admin/pages/MenuPage.tsx").then((module) => ({
    default: module.MenuPage,
  })),
);
const OrdersPage = lazy(() =>
  import("../features/admin/pages/OrdersPage.tsx").then((module) => ({
    default: module.OrdersPage,
  })),
);
const ManualOrderPage = lazy(() =>
  import("../features/admin/pages/ManualOrderPage.tsx").then((module) => ({
    default: module.ManualOrderPage,
  })),
);
const RecipesPage = lazy(() =>
  import("../features/admin/pages/RecipesPage.tsx").then((module) => ({
    default: module.RecipesPage,
  })),
);
const ReportsPage = lazy(() =>
  import("../features/admin/pages/ReportsPage.tsx").then((module) => ({
    default: module.ReportsPage,
  })),
);
const StaffConsumptionPage = lazy(() =>
  import("../features/admin/pages/StaffConsumptionPage.tsx").then((module) => ({
    default: module.StaffConsumptionPage,
  })),
);
const SettingsPage = lazy(() =>
  import("../features/admin/pages/SettingsPage.tsx").then((module) => ({
    default: module.SettingsPage,
  })),
);
const TablesPage = lazy(() =>
  import("../features/admin/pages/TablesPage.tsx").then((module) => ({
    default: module.TablesPage,
  })),
);
const OrderDetailPage = lazy(() =>
  import("../features/admin/pages/OrderDetailPage.tsx").then((module) => ({
    default: module.OrderDetailPage,
  })),
);
const KitchenPage = lazy(() =>
  import("../features/kitchen/KitchenPage").then((module) => ({ default: module.KitchenPage })),
);

const DailySpecialsPage = lazy(() => import("../features/admin/pages/DailySpecialsPage.tsx"));

const RouteLoadingFallback = () => (
  <div className="flex min-h-screen items-center justify-center bg-background px-4 text-sm text-muted-foreground">
    Loading...
  </div>
);

// dev override: allow forcing admin routes locally using Vite env or localStorage.
// - set `VITE_FORCE_ADMIN=true` in frontend_pos/.env OR
// - run `localStorage.setItem('forceAdmin','1')` in the browser console
// This makes it easy to test admin pages on localhost without editing hosts file.
const envForceAdmin = import.meta.env.VITE_FORCE_ADMIN === "true";
const storageForceAdmin =
  typeof window !== "undefined" && localStorage.getItem("forceAdmin") === "1";
const isAdminHost =
  window.location.hostname.startsWith("admin.") ||
  window.location.hostname === import.meta.env.VITE_ADMIN_HOST?.trim().toLowerCase() ||
  envForceAdmin ||
  storageForceAdmin;
const staffRoutesEnabled = isAdminHost || Boolean(deployment.workspaceId) || deployment.hostedDemo;
const getDefaultLandingPath = () => (isAdminHost ? "/admin" : "/");
const getUnauthorizedRedirectPath = () => (staffRoutesEnabled ? "/login" : "/waiter");

const AdminHomeRedirect = () => {
  const user = useAuthStore((state) => state.user);
  return <Navigate to={getDefaultAdminPath(user?.role)} replace />;
};

const RequireAdminRole = ({ children }: { children: ReactElement }) => {
  const user = useAuthStore((state) => state.user);

  if (user?.role !== "ADMIN") {
    return <Navigate to={getDefaultAdminPath(user?.role)} replace />;
  }

  return children;
};

const AppRoutes = () => {
  const navigate = useNavigate();
  const bootstrap = useAuthStore((state) => state.bootstrap);
  const hasBootstrapped = useRef(false);

  useEffect(() => {
    if (hasBootstrapped.current) return;
    hasBootstrapped.current = true;
    bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      useAuthStore.getState().clearAuth();
      navigate(getUnauthorizedRedirectPath(), { replace: true });
    });

    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  return (
    <>
      <CustomerOrderStatusListener />
      <Toaster position="top-right" toastOptions={{ duration: 3200 }} />
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/privacy-policy" element={<PublicLegalPage kind="privacy" />} />
          <Route path="/terms-of-use" element={<PublicLegalPage kind="terms" />} />
          <Route
            path="/menu"
            element={PUBLIC_MENU_ENABLED ? <PublicMenuPage /> : <Navigate to="/" replace />}
          />
          <Route element={<OrderingLayout />}>
            <Route path="/waiter" element={<CustomerOrderModePage />} />
            <Route path="/waiter/menu" element={<CustomerMenuPage />} />
            <Route path="/waiter/menu/:id" element={<CustomerMenuDetailPage />} />
            <Route path="/delivery" element={<CustomerOrderModePage />} />
            <Route path="/delivery/menu" element={<CustomerMenuPage />} />
            <Route path="/delivery/menu/:id" element={<CustomerMenuDetailPage />} />
            <Route path="/delivery/checkout" element={<CustomerCheckoutPage />} />
            <Route path="/customer/cart" element={<CustomerCartPage />} />
            <Route path="/customer/checkout" element={<CustomerCheckoutPage />} />
            <Route path="/customer/order/success/:id" element={<CustomerOrderSuccessPage />} />
            <Route path="/customer/orders" element={<CustomerOrdersPage />} />
            <Route path="/customer/more" element={<CustomerMorePage />} />
          </Route>
          {staffRoutesEnabled ? (
            <>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<RequireAuth />}>
                <Route path="/admin" element={<AdminLayout />}>
                  <Route index element={<AdminHomeRedirect />} />
                  <Route
                    path="dashboard"
                    element={
                      <RequireAdminRole>
                        <DashboardPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route path="orders" element={<OrdersPage />} />
                  <Route path="kitchen" element={<KitchenPage />} />
                  <Route path="manual-order" element={<ManualOrderPage />} />
                  <Route path="order-detail" element={<OrderDetailPage />} />
                  <Route path="tables" element={<TablesPage />} />
                  <Route path="menu" element={<MenuPage />} />
                  <Route
                    path="daily-specials"
                    element={
                      <RequireAdminRole>
                        <DailySpecialsPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route path="categories" element={<CategoriesPage />} />
                  <Route path="customizations" element={<CustomizationsPage />} />
                  <Route
                    path="product-stock"
                    element={<RequireAdminRole><ProductStockPage /></RequireAdminRole>}
                  />
                  <Route
                    path="purchase-orders"
                    element={<RequireAdminRole><PurchaseOrdersPage /></RequireAdminRole>}
                  />
                  <Route path="cash-shifts" element={<RequireAdminRole><CashShiftsPage /></RequireAdminRole>} />
                  <Route path="customers" element={<RequireAdminRole><CustomersPage /></RequireAdminRole>} />
                  <Route path="staff-activity" element={<RequireAdminRole><StaffActivityPage /></RequireAdminRole>} />
                  <Route path="suppliers" element={<RequireAdminRole><SuppliersPage /></RequireAdminRole>} />
                  <Route
                    path="inventory"
                    element={
                      <RequireAdminRole>
                        <InventoryPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route
                    path="inventory-fifo"
                    element={
                      <RequireAdminRole>
                        <InventoryFifoPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route
                    path="recipes"
                    element={
                      <RequireAdminRole>
                        <RecipesPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route
                    path="staff-consumption"
                    element={
                      <RequireAdminRole>
                        <StaffConsumptionPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route
                    path="expenses"
                    element={
                      <RequireAdminRole>
                        <ExpensesPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route
                    path="reports"
                    element={
                      <RequireAdminRole>
                        <ReportsPage />
                      </RequireAdminRole>
                    }
                  />
                  <Route
                    path="settings"
                    element={
                      <RequireAdminRole>
                        <SettingsPage />
                      </RequireAdminRole>
                    }
                  />
                </Route>
              </Route>
            </>
          ) : (
            <>
              <Route path="/login" element={<Navigate to="/waiter" replace />} />
              <Route path="/admin/*" element={<Navigate to="/waiter" replace />} />
            </>
          )}
          <Route path="/" element={<HomeRoute isAdminHost={isAdminHost} />} />
          <Route path="*" element={<Navigate to={getDefaultLandingPath()} replace />} />
        </Routes>
      </Suspense>
    </>
  );
};

export default function App() {
  return (
    <CustomerCartProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </CustomerCartProvider>
  );
}
