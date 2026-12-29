import { useLayoutEffect } from "react";
import { presentationStyle, type ShopPresentation } from "./presentation";

// Callers pass only resolved shop upload URLs, never raw settings values.
export function useBrandIdentity(
  profile?: Partial<ShopPresentation> & { logoUrl?: string | null },
) {
  const logo = profile?.logoUrl;
  const primary = presentationStyle(profile)["--primary"];
  useLayoutEffect(() => {
    const tag = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!tag) return;
    const previous = tag.content;
    tag.content = String(primary);
    return () => {
      tag.content = previous;
    };
  }, [primary]);

  useLayoutEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon || !logo) return;
    const original = icon.cloneNode() as HTMLLinkElement;
    const image = new window.Image();
    image.onload = () => {
      icon.removeAttribute("type");
      icon.href = logo;
    };
    image.src = logo;
    return () => {
      image.onload = null;
      icon.replaceWith(original);
    };
  }, [logo]);
}
