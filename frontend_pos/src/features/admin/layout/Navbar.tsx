import { Bell, Camera, Globe, LogOut, Menu, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { listLowStock } from "../../../api/inventoryApi";
import { useLanguage } from "../../../contexts/LanguageContext";
import { useAuthStore } from "../../../stores/authStore";
import type { InventoryItem } from "../../../types/domain";

interface NavbarProps {
  onMobileMenuClick: () => void;
}

export const Navbar = ({ onMobileMenuClick }: NavbarProps) => {
  const navigate = useNavigate();
  const { language, setLanguage } = useLanguage();
  const { user, logout } = useAuthStore();
  const notificationRef = useRef<HTMLDivElement>(null);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [lowStockItems, setLowStockItems] = useState<InventoryItem[]>([]);
  const [isLoadingLowStock, setIsLoadingLowStock] = useState(false);

  const handleLanguageToggle = () => {
    const order = ["EN", "TH", "MM"] as const;
    const index = order.indexOf(language);
    setLanguage(order[(index + 1) % order.length]);
  };

  const handleLogout = async () => {
    try {
      await logout();
      toast.success("Logged out successfully");
      navigate("/login", { replace: true });
    } catch {
      toast.error("Unable to log out right now");
    }
  };

  const fetchLowStockItems = async () => {
    try {
      setIsLoadingLowStock(true);
      const items = await listLowStock();
      setLowStockItems(items ?? []);
    } catch {
      toast.error("Unable to load stock reminders");
    } finally {
      setIsLoadingLowStock(false);
    }
  };

  useEffect(() => {
    void fetchLowStockItems();
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleNotificationToggle = async () => {
    const nextState = !isNotificationsOpen;
    setIsNotificationsOpen(nextState);

    if (nextState) {
      await fetchLowStockItems();
    }
  };

  const handleSaveRestockPhoto = async () => {
    if (lowStockItems.length === 0) {
      toast.error("No reminders to save");
      return;
    }

    try {
      const width = 700;
      const lineHeight = 28;
      const headerHeight = 60;
      const padding = 24;
      const lines = [
        "Restock reminders",
        `${lowStockItems.length} item${lowStockItems.length === 1 ? "" : "s"} need attention`,
        "",
      ];

      lowStockItems.forEach((item) => {
        lines.push(`${item.name}`);
        lines.push(`Current: ${item.current_stock} ${item.unit} • Minimum: ${item.minimum_stock} ${item.unit}`);
        lines.push("");
      });

      const height = padding * 2 + headerHeight + lines.length * lineHeight;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Unable to create canvas context");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#1f2937";
      ctx.textBaseline = "top";
      ctx.font = "700 22px Inter, sans-serif";
      ctx.fillText("Restock reminders", padding, padding);

      ctx.font = "400 16px Inter, sans-serif";
      ctx.fillStyle = "#6b7280";
      ctx.fillText(`${lowStockItems.length} item${lowStockItems.length === 1 ? "" : "s"} need attention`, padding, padding + 32);

      ctx.fillStyle = "#111827";
      ctx.font = "500 16px Inter, sans-serif";
      let y = padding + headerHeight;

      lowStockItems.forEach((item) => {
        ctx.fillText(item.name, padding, y);
        y += lineHeight;
        ctx.font = "400 14px Inter, sans-serif";
        ctx.fillStyle = "#4b5563";
        ctx.fillText(`Current: ${item.current_stock} ${item.unit} • Minimum: ${item.minimum_stock} ${item.unit}`, padding, y);
        y += lineHeight;
        ctx.fillStyle = "#eab308";
        ctx.font = "500 14px Inter, sans-serif";
        ctx.fillText("Restock", padding, y);
        y += lineHeight + 8;
        ctx.fillStyle = "#111827";
        ctx.font = "500 16px Inter, sans-serif";
      });

      let imageUrl: string;
      if (typeof canvas.toBlob === "function") {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (blob) {
          imageUrl = URL.createObjectURL(blob);
        } else {
          imageUrl = canvas.toDataURL("image/png");
        }
      } else {
        imageUrl = canvas.toDataURL("image/png");
      }

      const link = document.createElement("a");
      link.href = imageUrl;
      link.download = "restock-reminders.png";
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (imageUrl.startsWith("blob:")) {
        URL.revokeObjectURL(imageUrl);
      }
      toast.success("Saved reminder image");
    } catch (error) {
      console.error(error);
      toast.error("Failed to save reminder image");
    }
  };

  return (
    <div className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b border-border bg-card px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          className="rounded-lg p-2 text-muted-foreground hover:bg-muted md:hidden"
          onClick={onMobileMenuClick}
          aria-label="Toggle menu"
          title="Toggle menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold leading-tight text-foreground sm:text-lg">
            Welcome back{user?.name ? `, ${user.name}` : ""}
          </h2>
          <p className="hidden text-xs text-muted-foreground sm:block">Daily operations overview</p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
        <button
          onClick={handleLanguageToggle}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-muted"
          type="button"
        >
          <Globe className="h-4 w-4 text-muted-foreground" />
          <span>{language}</span>
        </button>

        <div className="relative" ref={notificationRef}>
          <button
            type="button"
            className="relative rounded-lg p-2 hover:bg-muted"
            onClick={handleNotificationToggle}
            aria-label="View low-stock notifications"
            aria-expanded={isNotificationsOpen}
          >
            <Bell className="h-5 w-5 text-muted-foreground" />
            {lowStockItems.length > 0 && (
              <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                {lowStockItems.length > 9 ? "9+" : lowStockItems.length}
              </span>
            )}
          </button>

          {isNotificationsOpen && (
            <div className="absolute right-0 top-full z-30 mt-2 w-80 rounded-xl border border-border bg-card p-3 shadow-lg">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-foreground">Restock reminders</p>
                  <p className="text-xs text-muted-foreground">
                    {lowStockItems.length} item{lowStockItems.length === 1 ? "" : "s"} need attention
                  </p>
                </div>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
                  onClick={handleSaveRestockPhoto}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Save photo
                </button>
              </div>

              {isLoadingLowStock ? (
                <p className="text-sm text-muted-foreground">Loading reminders...</p>
              ) : lowStockItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">No low-stock ingredients right now.</p>
              ) : (
                <div className="space-y-2">
                  <ul className="space-y-2">
                    {lowStockItems.map((item) => (
                      <li key={item.id} className="rounded-lg border border-border/70 bg-muted/20 p-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-foreground">{item.name}</p>
                            <p className="text-xs text-muted-foreground">
                              Current: {item.current_stock} {item.unit} • Minimum: {item.minimum_stock} {item.unit}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="text-xs font-medium text-primary hover:underline"
                            onClick={() => navigate("/admin/inventory")}
                          >
                            Restock
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="hidden items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm sm:flex">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <User className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <p className="text-sm">{user?.name ?? "Admin"}</p>
            <p className="text-xs text-muted-foreground">{user?.email ?? ""}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="rounded-lg p-2 text-muted-foreground hover:bg-muted"
          aria-label="Logout"
        >
          <LogOut className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};
