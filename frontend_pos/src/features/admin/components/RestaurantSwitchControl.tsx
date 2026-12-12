import { Capacitor, registerPlugin } from "@capacitor/core";
import { ArrowLeftRight } from "lucide-react";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { cn } from "../../../shared/ui/utils";

const pluginName = "NativeRestaurantSelector";
const selector = registerPlugin<{
  getRestaurant: () => Promise<{ label: string }>;
  openPicker: () => Promise<void>;
}>(pluginName);

interface RestaurantSwitchControlProps {
  location: "staff-menu" | "login";
  collapsed?: boolean;
  onOpen?: () => void;
}

export function RestaurantSwitchControl({
  location,
  collapsed,
  onOpen,
}: RestaurantSwitchControlProps) {
  const available =
    Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable(pluginName);
  const [restaurant, setRestaurant] = useState<string>();

  useEffect(() => {
    if (!available) return;

    let mounted = true;
    void selector
      .getRestaurant()
      .then(({ label }) => {
        if (mounted) setRestaurant(label);
      })
      .catch(() => {
        // The switch still works when the current label cannot be read.
      });
    return () => {
      mounted = false;
    };
  }, [available]);

  if (!available) return null;

  const openPicker = async () => {
    try {
      await selector.openPicker();
      onOpen?.();
    } catch {
      toast.error("Unable to open the restaurant selector.");
    }
  };

  if (location === "login") {
    return (
      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2 text-sm text-muted-foreground">
        {restaurant && <span>{restaurant}</span>}
        <button
          type="button"
          className="rounded px-1 py-2 text-primary underline underline-offset-2 hover:text-primary/80"
          onClick={() => void openPicker()}
        >
          Switch restaurant
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-label="Switch restaurant"
      title={restaurant ? `Switch restaurant · ${restaurant}` : "Switch restaurant"}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-lg px-4 py-2 text-left transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        collapsed && "md:justify-center md:px-0",
      )}
      onClick={() => void openPicker()}
    >
      <ArrowLeftRight className="h-5 w-5 shrink-0" aria-hidden />
      <span className={cn("min-w-0", collapsed && "md:hidden")}>
        <span className="block">Switch restaurant</span>
        {restaurant && <span className="block truncate text-xs opacity-70">{restaurant}</span>}
      </span>
    </button>
  );
}
