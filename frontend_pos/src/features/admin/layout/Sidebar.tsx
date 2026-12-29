import * as Dialog from "@radix-ui/react-dialog";
import { BrandImage } from "../../../shared/BrandImage";
import { PRODUCT_IDENTITY } from "../../../config/product";
import {
  X,
  Users,
  BarChart3,
  Wallet,
  History,
  ChevronDown,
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
  Truck,
  Boxes,
  Store,
  ClipboardCheck,
  Tag,
} from "lucide-react";
import { useShopBrand, useCatalogTerms } from "./shopBrand";
import { registerTerms, useStaffWorkflow } from "./staffWorkflow";
import { shopLogoUrl } from "../../../shared/shopProfile";
import { API_BASE_URL } from "../../../api/client";
import { NavLink, useLocation } from "react-router-dom";
import { cn } from "../../../shared/ui/utils";
import { useAuthStore } from "../../../stores/authStore";
import { RestaurantSwitchControl } from "../components/RestaurantSwitchControl";

interface Entry {
  icon: typeof Coffee;
  label: string;
  path: string;
  adminOnly?: boolean;
  disabled?: boolean;
}
const daily = (create: string): Entry[] => [
  { icon: LayoutDashboard, label: "Dashboard", path: "/admin/dashboard", adminOnly: true },
  { icon: ShoppingCart, label: create, path: "/admin/manual-order" },
  { icon: ShoppingBag, label: "Orders", path: "/admin/orders" },
];
const kitchen: Entry = { icon: ChefHat, label: "Kitchen", path: "/admin/kitchen" };
const tables: Entry = { icon: Table2, label: "Tables", path: "/admin/tables" };
const foodTools: Entry[] = [
  { icon: BookOpen, label: "Recipes", path: "/admin/recipes", disabled: true, adminOnly: true },
  { icon: Star, label: "Daily Specials", path: "/admin/daily-specials", adminOnly: true },
];
const productStock: Entry = {
  icon: Boxes,
  label: "Product stock",
  path: "/admin/product-stock",
  adminOnly: true,
};
const purchasing: Entry[] = [
  {
    icon: ClipboardCheck,
    label: "Purchase orders",
    path: "/admin/purchase-orders",
    adminOnly: true,
  },
  { icon: Truck, label: "Suppliers", path: "/admin/suppliers", adminOnly: true },
];
const ingredients: Entry[] = [
  { icon: Package, label: "Ingredients", path: "/admin/inventory", adminOnly: true },
  {
    icon: Layers,
    label: "Ingredient batches (FIFO)",
    path: "/admin/inventory-fifo",
    adminOnly: true,
  },
];
const consumption: Entry = {
  icon: ClipboardList,
  label: "Staff Consumption",
  path: "/admin/staff-consumption",
  adminOnly: true,
};
const management: Entry[] = [
  { icon: Users, label: "Customers", path: "/admin/customers", adminOnly: true },
  { icon: Wallet, label: "Cash drawer", path: "/admin/cash-shifts", adminOnly: true },
  { icon: History, label: "Staff activity", path: "/admin/staff-activity", adminOnly: true },
  { icon: ReceiptText, label: "Expenses", path: "/admin/expenses", adminOnly: true },
  { icon: BarChart3, label: "Reports", path: "/admin/reports", adminOnly: true },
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
  const { brand } = useShopBrand();
  const terms = useCatalogTerms();
  const { settings } = useStaffWorkflow();
  const shortcuts = daily(registerTerms(settings).create);
  const secondary: Entry[] = [];
  (settings?.automaticKitchen ? shortcuts : secondary).push(kitchen);
  (settings?.tableOrdering ? shortcuts : secondary).push(tables);
  const expanded = isMobileOpen || isDesktopExpanded;
  const retail =
    settings?.stockedProductDefault && !settings.tableOrdering && !settings.automaticKitchen;
  const stock: Entry[] = [];
  (settings?.stockedProductDefault ? shortcuts : stock).push(productStock);
  stock.push(...purchasing);
  (retail ? secondary : stock).push(...ingredients);
  stock.push(consumption);
  const food = brand?.storefrontPreset === "FOOD";
  const { pathname } = useLocation();
  const allowed = (item: Entry) => user?.role === "ADMIN" || !item.adminOnly;
  const catalog: Entry[] = [
    { icon: food ? Coffee : Store, label: terms.catalog, path: "/admin/menu" },
    { icon: Tag, label: "Categories", path: "/admin/categories" },
    { icon: SlidersHorizontal, label: "Customizations", path: "/admin/customizations" },
  ];
  const groups = [
    { title: "Catalog", items: catalog },
    { title: "Stock", items: stock },
    { title: "Business", items: management },
    { title: "Food service", items: [...secondary, ...foodTools] },
  ];
  const link = (item: Entry) => {
    const Icon = item.icon;
    if (item.disabled)
      return (
        <span
          key={item.path}
          aria-disabled="true"
          title={item.label + " (disabled)"}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-lg px-4 text-sidebar-foreground/40",
            !expanded && "md:justify-center md:px-0",
          )}
        >
          <Icon className="h-5 w-5 shrink-0" />
          <span className={cn(!expanded && "md:hidden")}>{item.label}</span>
        </span>
      );
    return (
      <NavLink
        key={item.path}
        to={item.path}
        title={item.label}
        aria-label={item.label}
        className={({ isActive }) =>
          cn(
            "flex min-h-11 items-center gap-3 rounded-lg px-4 transition-colors",
            !expanded && "md:justify-center md:px-0",
            isActive
              ? "bg-sidebar-primary text-sidebar-primary-foreground"
              : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          )
        }
        onClick={onMobileClose}
      >
        <Icon className="h-5 w-5 shrink-0" />
        <span className={cn(!expanded && "md:hidden")}>{item.label}</span>
      </NavLink>
    );
  };

  const panel = (
    <aside
      style={{
        top: "var(--demo-notice-height, 0px)",
        height: "calc(100dvh - var(--demo-notice-height, 0px))",
      }}
      className={cn(
        // allow inner flex children to scroll by constraining min-height
        "fixed inset-y-0 left-0 z-40 h-screen w-64 max-w-full flex-col min-h-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200",
        isMobileOpen ? "flex" : "hidden md:flex",
        expanded ? "md:w-64" : "md:w-20",
      )}
    >
      {isMobileOpen && <Dialog.Title className="sr-only">Staff navigation</Dialog.Title>}
      <div
        className={cn(
          "border-b border-sidebar-border p-4 transition-all duration-200",
          expanded ? "md:p-6" : "md:p-3",
        )}
      >
        <div
          className={cn(
            "flex items-center transition-all duration-200",
            expanded ? "justify-between gap-3" : "md:justify-center",
          )}
        >
          <div className={cn("min-w-0", !expanded && "md:hidden")}>
            <div className="flex items-center gap-2">
              <BrandImage
                className="h-8 w-8 rounded-lg bg-white object-contain"
                src={shopLogoUrl(brand?.logoUrl, API_BASE_URL) || PRODUCT_IDENTITY.logoUrl}
                alt=""
              />
              <h1 className="truncate text-lg font-semibold" title={brand?.name}>
                {brand?.name || PRODUCT_IDENTITY.name}
              </h1>
            </div>
            <p className="mt-1 truncate text-sm text-sidebar-foreground/60">
              {user?.role === "WAITER"
                ? retail
                  ? "Staff portal"
                  : "Waiter Portal"
                : "Shop Management"}
            </p>
          </div>
          {isMobileOpen && (
            <Dialog.Close
              type="button"
              aria-label="Close sidebar"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-sidebar-accent"
            >
              <X className="h-5 w-5" />
            </Dialog.Close>
          )}
          <button
            type="button"
            className={cn(
              "group relative hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:inline-flex",
              !expanded && "md:flex",
            )}
            onClick={onDesktopToggle}
            aria-label={expanded ? "Collapse sidebar" : "Open sidebar"}
          >
            {expanded ? (
              <PanelLeftClose className="h-5 w-5" />
            ) : (
              <PanelLeftOpen className="h-5 w-5" />
            )}
            <span
              className={cn(
                "pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-md bg-neutral-950 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100",
                expanded && "right-full left-auto mr-3 ml-0",
              )}
            >
              {expanded ? "Collapse sidebar" : "Open sidebar"}
            </span>
          </button>
        </div>
      </div>

      <nav
        aria-label="Staff navigation"
        className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-4"
      >
        <RestaurantSwitchControl
          location="staff-menu"
          collapsed={!expanded}
          onOpen={onMobileClose}
        />
        {shortcuts.filter(allowed).map(link)}
        {groups.map((group) => {
          const entries = group.items.filter(allowed);
          if (!entries.length) return null;
          const current = entries.some((item) => item.path === pathname);
          return (
            <details
              key={group.title + String(expanded)}
              open={!expanded || current || group.items === catalog}
              className="group border-t border-sidebar-border pt-1"
            >
              <summary
                className={cn(
                  "flex min-h-10 cursor-pointer list-none items-center justify-between px-4 text-sm font-medium text-sidebar-foreground/75 hover:text-sidebar-foreground [&::-webkit-details-marker]:hidden",
                  !expanded && "md:hidden",
                )}
              >
                {group.title}
                <ChevronDown
                  className="h-4 w-4 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              {entries.map(link)}
            </details>
          );
        })}
        {user?.role === "ADMIN" &&
          link({ icon: Settings, label: "Settings", path: "/admin/settings" })}
      </nav>

      <div
        className={cn(
          "border-t border-sidebar-border p-4 text-xs text-sidebar-foreground/50",
          !expanded && "md:text-center",
        )}
      >
        {expanded ? PRODUCT_IDENTITY.name : "POS"}
      </div>
    </aside>
  );

  if (!isMobileOpen) return panel;
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-30 bg-black/40" />
      <Dialog.Content asChild aria-describedby={undefined}>
        {panel}
      </Dialog.Content>
    </Dialog.Portal>
  );
};
