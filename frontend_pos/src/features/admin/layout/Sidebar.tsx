import { PRODUCT_IDENTITY } from "../../../config/product";
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Coffee,
  ChefHat,
  LayoutDashboard,
  Layers,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Settings,
  ShoppingCart,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Table2,
  Tag,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { cn } from "../../../shared/ui/utils";
import { useAuthStore } from "../../../stores/authStore";
import { RestaurantSwitchControl } from "../components/RestaurantSwitchControl";

const menuItems = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/dashboard", adminOnly: true },
  { icon: ShoppingBag, label: "Orders", path: "/admin/orders" },
  { icon: ChefHat, label: "Kitchen", path: "/admin/kitchen" },
  { icon: ShoppingCart, label: "New Order", path: "/admin/manual-order" },
  { icon: Table2, label: "Tables", path: "/admin/tables" },
  { icon: Coffee, label: "Menu", path: "/admin/menu" },
  { icon: Star, label: "Daily Specials", path: "/admin/daily-specials", adminOnly: true },
  { icon: Tag, label: "Categories", path: "/admin/categories" },
  { icon: SlidersHorizontal, label: "Customizations", path: "/admin/customizations" },
  { icon: Package, label: "Inventory", path: "/admin/inventory", adminOnly: true },
  { icon: Layers, label: "Inventory FIFO", path: "/admin/inventory-fifo", adminOnly: true },
  { icon: BookOpen, label: "Recipes", path: "/admin/recipes", disabled: true, adminOnly: true },
  {
    icon: ClipboardList,
    label: "Staff Consumption",
    path: "/admin/staff-consumption",
    adminOnly: true,
  },
  { icon: ReceiptText, label: "Expenses", path: "/admin/expenses", adminOnly: true },
  { icon: BarChart3, label: "Reports", path: "/admin/reports", adminOnly: true },
  { icon: Settings, label: "Settings", path: "/admin/settings", adminOnly: true },
];

interface SidebarProps {
  isMobileOpen: boolean;
  isDesktopExpanded: boolean;
  onMobileClose: () => void;
  onDesktopToggle: () => void;
}

export const Sidebar = ({
  isMobileOpen,
  isDesktopExpanded,
  onMobileClose,
  onDesktopToggle,
}: SidebarProps) => {
  const user = useAuthStore((state) => state.user);
  const visibleMenuItems = menuItems.filter((item) => user?.role === "ADMIN" || !item.adminOnly);

  return (
    <>
      {isMobileOpen && (
        <button
          type="button"
          aria-label="Close sidebar"
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={onMobileClose}
        />
      )}
      <aside
        style={{
          top: "var(--demo-notice-height, 0px)",
          height: "calc(100vh - var(--demo-notice-height, 0px))",
        }}
        className={cn(
          // allow inner flex children to scroll by constraining min-height
          "fixed inset-y-0 left-0 z-40 flex h-screen w-64 transform flex-col min-h-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200 md:translate-x-0",
          isMobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
          isDesktopExpanded ? "md:w-64" : "md:w-20",
        )}
      >
        <div
          className={cn(
            "border-b border-sidebar-border p-4 transition-all duration-200",
            isDesktopExpanded ? "md:p-6" : "md:p-3",
          )}
        >
          <div
            className={cn(
              "flex items-center transition-all duration-200",
              isDesktopExpanded ? "justify-between gap-3" : "md:justify-center",
            )}
          >
            <div className={cn("min-w-0", !isDesktopExpanded && "md:hidden")}>
              <h1 className="truncate text-lg font-semibold">{PRODUCT_IDENTITY.name}</h1>
              <p className="mt-1 truncate text-sm text-sidebar-foreground/60">
                {user?.role === "WAITER" ? "Waiter Portal" : "Shop Management"}
              </p>
            </div>
            <button
              type="button"
              className={cn(
                "group relative hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:inline-flex",
                !isDesktopExpanded && "md:flex",
              )}
              onClick={onDesktopToggle}
              aria-label={isDesktopExpanded ? "Collapse sidebar" : "Open sidebar"}
            >
              {isDesktopExpanded ? (
                <PanelLeftClose className="h-5 w-5" />
              ) : (
                <PanelLeftOpen className="h-5 w-5" />
              )}
              <span
                className={cn(
                  "pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-md bg-neutral-950 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100",
                  isDesktopExpanded && "right-full left-auto mr-3 ml-0",
                )}
              >
                {isDesktopExpanded ? "Collapse sidebar" : "Open sidebar"}
              </span>
            </button>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-4 overflow-y-auto hide-scrollbar">
          <RestaurantSwitchControl
            location="staff-menu"
            collapsed={!isDesktopExpanded}
            onOpen={onMobileClose}
          />
          {visibleMenuItems.map((item) => {
            const Icon = item.icon;
            if (item.disabled) {
              return (
                <div
                  key={item.path}
                  title={`${item.label} (disabled)`}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-lg px-4 text-sidebar-foreground/40",
                    !isDesktopExpanded && "md:justify-center md:px-0",
                  )}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className={cn(!isDesktopExpanded && "md:hidden")}>{item.label}</span>
                </div>
              );
            }

            return (
              <NavLink
                key={item.path}
                to={item.path}
                title={item.label}
                className={({ isActive }) =>
                  cn(
                    "flex h-11 items-center gap-3 rounded-lg px-4 transition-colors",
                    !isDesktopExpanded && "md:justify-center md:px-0",
                    isActive
                      ? "bg-sidebar-primary text-sidebar-primary-foreground"
                      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                  )
                }
                onClick={onMobileClose}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className={cn(!isDesktopExpanded && "md:hidden")}>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div
          className={cn(
            "border-t border-sidebar-border p-4 text-xs text-sidebar-foreground/50",
            !isDesktopExpanded && "md:text-center",
          )}
        >
          v1.0.0
        </div>
      </aside>
    </>
  );
};
