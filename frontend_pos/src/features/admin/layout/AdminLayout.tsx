import * as Dialog from "@radix-ui/react-dialog";
import { useOnline } from "../../../shared/useOnline";
import { useState, useEffect, useCallback } from "react";
import { ShopBrandContext, brandOf, type ShopBrand } from "./shopBrand";
import {
  getOrderingSettings,
  getShopSettings,
  type OrderingSettings,
} from "../../../api/settingsApi";
import { StaffWorkflowContext } from "./staffWorkflow";
import { useBrandIdentity } from "../../../shared/useBrandIdentity";
import { shopLogoUrl } from "../../../shared/shopProfile";
import { API_BASE_URL } from "../../../api/client";
import { useStaffTheme } from "./useStaffTheme";
import { Outlet, useLocation } from "react-router-dom";
import { KitchenReadyNotice } from "../../kitchen/KitchenReadyNotice";
import { Sidebar } from "./Sidebar";
import { Navbar } from "./Navbar";
import { KitchenAutoPrintListener } from "../components/KitchenAutoPrintListener";

export const AdminLayout = () => {
  const online = useOnline();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarExpanded, setDesktopSidebarExpanded] = useState(true);

  const location = useLocation();
  useEffect(() => setMobileSidebarOpen(false), [location.key]);
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileSidebarOpen(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [mobileSidebarOpen]);

  const [brand, setBrand] = useState<ShopBrand>();
  const [settings, setSettings] = useState<OrderingSettings>();
  const [timeZone, setTimeZone] = useState<string>();
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [revision, reload] = useState(0);
  const onSaved = useCallback((next: OrderingSettings) => {
    setSettings((current) => (current && current.version >= next.version ? current : next));
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void getOrderingSettings()
        .then(({ settings, timeZone }) => {
          if (!active) return;
          onSaved(settings);
          setTimeZone(timeZone);
          setSettingsFailed(!timeZone);
        })
        .catch(() => {
          if (active) setSettingsFailed(true);
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [onSaved, revision]);
  const theme = useStaffTheme(brand);
  useBrandIdentity({ ...brand, logoUrl: shopLogoUrl(brand?.logoUrl, API_BASE_URL) });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    getShopSettings()
      .then((profile) => {
        if (active) setBrand((saved) => saved ?? brandOf(profile));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <ShopBrandContext.Provider
      value={{
        brand,
        failed,
        retry: () => {
          setFailed(false);
          setAttempt((x) => x + 1);
        },
        onSaved: (profile) => {
          setFailed(false);
          setBrand(brandOf(profile));
        },
      }}
    >
      <StaffWorkflowContext.Provider
        value={{
          settings,
          onSaved,
          timeZone,
          settingsFailed,
          retrySettings: () => reload((n) => n + 1),
        }}
      >
        <div
          style={{
            minHeight: "calc(100vh - var(--demo-notice-height, 0px))",
          }}
          className="min-h-screen bg-background"
        >
          <KitchenAutoPrintListener />
          <Dialog.Root open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
            <Sidebar
              isMobileOpen={mobileSidebarOpen}
              isDesktopExpanded={desktopSidebarExpanded}
              onMobileClose={() => setMobileSidebarOpen(false)}
              onDesktopToggle={() => setDesktopSidebarExpanded((prev) => !prev)}
            />
            <div
              style={{ height: "calc(100vh - var(--demo-notice-height, 0px))" }}
              className={`flex h-screen min-h-0 flex-col overflow-hidden transition-all duration-200 ${
                desktopSidebarExpanded ? "md:ml-64" : "md:ml-20"
              }`}
            >
              <Navbar {...theme} />
              {!online && (
                <div
                  role="status"
                  className="shrink-0 bg-warning px-4 py-2 text-sm text-warning-foreground"
                >
                  Offline. Displayed stock and bills may be out of date. Reconnect before saving or
                  taking payment.
                </div>
              )}
              <KitchenReadyNotice />
              <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                <Outlet />
              </main>
            </div>
          </Dialog.Root>
        </div>
      </StaffWorkflowContext.Provider>
    </ShopBrandContext.Provider>
  );
};
