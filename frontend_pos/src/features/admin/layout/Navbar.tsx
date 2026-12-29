import * as Dialog from "@radix-ui/react-dialog";
import { Bell, Camera, Sun, Moon, Globe, LogOut, Menu, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { listLowStock } from "../../../api/inventoryApi";
import { useLanguage } from "../../../contexts/LanguageContext";
import { useAuthStore } from "../../../stores/authStore";
import type { InventoryItem } from "../../../types/domain";

interface NavbarProps {
  dark: boolean;
  toggleTheme: () => void;
}

export const Navbar = ({ dark, toggleTheme }: NavbarProps) => {
  const navigate = useNavigate();
  const { language, setLanguage } = useLanguage();
  const { user, logout } = useAuthStore();
  const canReadIngredients = user?.role === "ADMIN";
  const notificationRef = useRef<HTMLDivElement>(null);
  const reminderRequest = useRef(0);
  const [reminderFailed, setReminderFailed] = useState(false);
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
    const request = ++reminderRequest.current;
    setIsLoadingLowStock(true);
    setReminderFailed(false);
    try {
      const items = await listLowStock();
      if (request === reminderRequest.current) setLowStockItems(items ?? []);
    } catch {
      if (request !== reminderRequest.current) return;
      setLowStockItems([]);
      setReminderFailed(true);
    } finally {
      if (request === reminderRequest.current) setIsLoadingLowStock(false);
    }
  };

  useEffect(() => {
    if (canReadIngredients) void fetchLowStockItems();
    else {
      reminderRequest.current++;
      setLowStockItems([]);
      setIsNotificationsOpen(false);
    }
  }, [canReadIngredients]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };

    if (!isNotificationsOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsNotificationsOpen(false);
      notificationRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", escape);
    };
  }, [isNotificationsOpen]);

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
        lines.push(
          `Current: ${item.current_stock} ${item.unit} • Minimum: ${item.minimum_stock} ${item.unit}`,
        );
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
      ctx.fillText(
        `${lowStockItems.length} item${lowStockItems.length === 1 ? "" : "s"} need attention`,
        padding,
        padding + 32,
      );

      ctx.fillStyle = "#111827";
      ctx.font = "500 16px Inter, sans-serif";
      let y = padding + headerHeight;

      lowStockItems.forEach((item) => {
        ctx.fillText(item.name, padding, y);
        y += lineHeight;
        ctx.font = "400 14px Inter, sans-serif";
        ctx.fillStyle = "#4b5563";
        ctx.fillText(
          `Current: ${item.current_stock} ${item.unit} • Minimum: ${item.minimum_stock} ${item.unit}`,
          padding,
          y,
        );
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
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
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
        <Dialog.Trigger
          type="button"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted md:hidden"
          onClick={() => setIsNotificationsOpen(false)}
          aria-label="Toggle menu"
          title="Toggle menu"
        >
          <Menu className="h-5 w-5" />
        </Dialog.Trigger>
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold leading-tight text-foreground sm:text-lg">
            Welcome back{user?.name ? `, ${user.name}` : ""}
          </h2>
          <p className="hidden text-xs text-muted-foreground sm:block">Daily operations overview</p>
        </div>
      </div>

      <div className="flex items-center gap-0.5 sm:gap-3">
        <button
          type="button"
          aria-label="Dark mode"
          aria-pressed={dark}
          title={dark ? "Use light mode" : "Use dark mode"}
          className="rounded-lg p-2 text-muted-foreground hover:bg-muted"
          onClick={toggleTheme}
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <button
          onClick={handleLanguageToggle}
          className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted"
          type="button"
        >
          <Globe className="h-4 w-4 text-muted-foreground" />
          <span>{language}</span>
        </button>

        {canReadIngredients && (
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
              <div className="fixed inset-x-3 top-[calc(var(--demo-notice-height,0px)+4rem)] z-30 max-h-[calc(100dvh-var(--demo-notice-height,0px)-5rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-3 shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Ingredient reminders</p>
                    {!isLoadingLowStock && !reminderFailed && (
                      <p className="text-xs text-muted-foreground">
                        {lowStockItems.length} item{lowStockItems.length === 1 ? "" : "s"} need
                        attention
                      </p>
                    )}
                  </div>
                  {!isLoadingLowStock && lowStockItems.length > 0 && (
                    <button
                      type="button"
                      className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
                      onClick={handleSaveRestockPhoto}
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Save photo
                    </button>
                  )}
                </div>

                {isLoadingLowStock ? (
                  <p className="text-sm text-muted-foreground">Loading reminders...</p>
                ) : reminderFailed ? (
                  <div role="alert" className="flex items-center justify-between gap-2 text-sm">
                    Unable to load ingredient reminders.
                    <button
                      type="button"
                      className="min-h-11 px-2 font-medium text-primary hover:underline"
                      onClick={() => void fetchLowStockItems()}
                    >
                      Retry
                    </button>
                  </div>
                ) : lowStockItems.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No low-stock ingredients right now.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <ul className="space-y-2">
                      {lowStockItems.map((item) => (
                        <li
                          key={item.id}
                          className="rounded-lg border border-border/70 bg-muted/20 p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 break-words">
                              <p className="text-sm font-medium text-foreground">{item.name}</p>
                              <p className="text-xs text-muted-foreground">
                                Current: {item.current_stock} {item.unit} • Minimum:{" "}
                                {item.minimum_stock} {item.unit}
                              </p>
                            </div>
                            <button
                              type="button"
                              className="text-xs font-medium text-primary hover:underline"
                              onClick={() => {
                                setIsNotificationsOpen(false);
                                navigate("/admin/inventory");
                              }}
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
        )}

        <div className="hidden min-w-0 max-w-40 items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm sm:flex lg:max-w-52">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <User className="h-4 w-4" />
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm">{user?.name ?? "Admin"}</p>
            <p className="truncate text-xs text-muted-foreground">{user?.email ?? ""}</p>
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
