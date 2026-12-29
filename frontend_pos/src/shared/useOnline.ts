import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

// This is a device hint only. An online browser can still lose an API response.
export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => window.navigator.onLine !== false,
    () => true,
  );
}
