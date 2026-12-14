import { useEffect, useState } from "react";
import { loadPublicPriceVisibility, type PublicShop } from "./publicMenu";

export function usePublicPrices(shop: PublicShop) {
  // Hide labels until this shop's preference is known; a failed request never flashes prices.
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;
    let timeout: number | undefined;
    const refresh = () => {
      controller?.abort();
      window.clearTimeout(timeout);
      const request = new AbortController();
      controller = request;
      timeout = window.setTimeout(() => request.abort(), 15000);
      void loadPublicPriceVisibility(shop, request.signal)
        .then((value) => {
          if (active && controller === request) setVisible(value);
        })
        .catch(() => {
          if (active && controller === request) setVisible(false);
        })
        .finally(() => {
          if (controller === request) window.clearTimeout(timeout);
        });
    };
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      controller?.abort();
      window.clearTimeout(timeout);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [shop]);
  return visible;
}
