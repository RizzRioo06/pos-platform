import { useCallback, useState } from "react";
import type { MenuViewMode } from "../shared/ui/MenuViewToggle";

export const useMenuViewPreference = (
  storageKey: string,
  defaultValue: MenuViewMode = "grid",
) => {
  const [viewMode, setViewModeState] = useState<MenuViewMode>(() => {
    const stored = window.localStorage.getItem(storageKey);
    return stored === "list" || stored === "grid" ? stored : defaultValue;
  });

  const setViewMode = useCallback(
    (value: MenuViewMode) => {
      window.localStorage.setItem(storageKey, value);
      setViewModeState(value);
    },
    [storageKey],
  );

  return [viewMode, setViewMode] as const;
};
