import { useState } from "react";
import { Outlet } from "react-router-dom";
import { KitchenReadyNotice } from "../../kitchen/KitchenReadyNotice";
import { Sidebar } from "./Sidebar";
import { Navbar } from "./Navbar";
import { KitchenAutoPrintListener } from "../components/KitchenAutoPrintListener";

export const AdminLayout = () => {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarExpanded, setDesktopSidebarExpanded] = useState(true);

  return (
    <div
      style={{ minHeight: "calc(100vh - var(--demo-notice-height, 0px))" }}
      className="min-h-screen bg-background"
    >
      <KitchenAutoPrintListener />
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
        <Navbar onMobileMenuClick={() => setMobileSidebarOpen((prev) => !prev)} />
        <KitchenReadyNotice />
        <main className="min-h-0 flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
