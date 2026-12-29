import { useLayoutEffect, useState } from "react";
import { deployment } from "../../../config/runtime";
import { PRODUCT_IDENTITY } from "../../../config/product";
import { presentationStyle, type ShopPresentation } from "../../../shared/presentation";

const storageKey = "pos." + deployment.id + ".staffTheme";

export function useStaffTheme(brand?: Partial<ShopPresentation> & { name: string }) {
  const [dark, setDark] = useState(() => {
    try {
      return window.localStorage.getItem(storageKey) === "dark";
    } catch {
      return false;
    }
  });

  useLayoutEffect(() => {
    const previous = document.title;
    document.title = brand?.name
      ? brand.name + " · " + PRODUCT_IDENTITY.name
      : PRODUCT_IDENTITY.name;
    return () => {
      document.title = previous;
    };
  }, [brand?.name]);

  // Dialogs and notifications can be rendered outside the layout in portals.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousDark = root.classList.contains("dark");
    root.classList.toggle("dark", dark);
    const previous = Object.entries(presentationStyle(brand, dark)).map(([key, value]) => {
      const oldValue = root.style.getPropertyValue(key);
      root.style.setProperty(key, String(value));
      return [key, oldValue] as const;
    });
    return () => {
      root.classList.toggle("dark", previousDark);
      for (const [key, value] of previous) root.style.setProperty(key, value);
    };
  }, [brand, dark]);

  function toggleTheme() {
    setDark(!dark);
    try {
      window.localStorage.setItem(storageKey, dark ? "light" : "dark");
    } catch {
      // The current screen still works in storage-restricted WebViews.
    }
  }
  return { dark, toggleTheme };
}
