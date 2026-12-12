import { ListOrdered, Menu, MoreHorizontal, ShoppingCart } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useLanguage } from "../../../contexts/LanguageContext";
import { useCustomerCart } from "../CustomerCartContext";
import { getCustomerText } from "../customerI18n";
import { getCustomerMenuPath } from "../customerSessionOrders";
import { BackToTopButton } from "./BackToTopButton";

export function BottomNav({ menuPathOverride }: { menuPathOverride?: string } = {}) {
  const { cartCount, orderMode, orderSource, tableId, identity } = useCustomerCart();
  const { language } = useLanguage();
  const menuPath =
    menuPathOverride ??
    getCustomerMenuPath(
      identity ?? {
        mode: orderMode,
        source: orderSource,
        tableId,
      },
    );
  const navItems = [
    { icon: Menu, label: getCustomerText(language, "menu"), path: menuPath },
    {
      badge: cartCount,
      icon: ShoppingCart,
      label: getCustomerText(language, "cart"),
      path: "/customer/cart",
    },
    { icon: ListOrdered, label: getCustomerText(language, "orders"), path: "/customer/orders" },
    { icon: MoreHorizontal, label: getCustomerText(language, "more"), path: "/customer/more" },
  ];

  return (
    <>
      <BackToTopButton />
      <nav
        className="customer-fixed-footer fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-2xl border-t border-border bg-card/95 shadow-[0_-8px_24px_rgba(45,31,20,0.08)] backdrop-blur"
        aria-label="Customer navigation"
      >
        <div className="grid grid-cols-4 pb-[env(safe-area-inset-bottom,0px)]">
          {navItems.map((item) => {
            const Icon = item.icon;
            const badge = item.badge ?? 0;
            return (
              <NavLink
                key={item.label}
                to={item.path}
                className={({ isActive }) =>
                  `relative flex min-w-0 flex-col items-center gap-1 px-1 py-3 text-xs transition-colors ${
                    isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                  }`
                }
              >
                <span className="relative">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {badge > 0 && (
                    <span className="absolute -right-3 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold leading-none text-destructive-foreground">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </>
  );
}
