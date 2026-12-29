import type { CSSProperties } from "react";

export const storefrontPresets = {
  SHOP: {
    name: "General shop",
    catalog: "Catalog",
    item: "Item",
    brandColor: "#175e55",
    accentColor: "#a7dace",
  },
  FOOD: {
    name: "Food & drink",
    catalog: "Menu",
    item: "Menu item",
    brandColor: "#8b492c",
    accentColor: "#ffd6b6",
  },
  RETAIL: {
    name: "Retail",
    catalog: "Products",
    item: "Product",
    brandColor: "#304aa1",
    accentColor: "#b5caff",
  },
} as const;
export type StorefrontPreset = keyof typeof storefrontPresets;
export interface ShopPresentation {
  storefrontPreset: StorefrontPreset;
  brandColor: string | null;
  accentColor: string | null;
  heroImageUrl: string | null;
  heroTitle: string | null;
  heroSubtitle: string | null;
  heroDescription: string | null;
  heroButtonLabel: string | null;
}

export function presentationOf(data: Partial<ShopPresentation> = {}): ShopPresentation {
  const clean = (value: unknown) => (typeof value === "string" ? value.trim() || null : null);
  const color = (value: unknown) =>
    typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
  return {
    storefrontPreset:
      data.storefrontPreset === "FOOD" || data.storefrontPreset === "RETAIL"
        ? data.storefrontPreset
        : "SHOP",
    brandColor: color(data.brandColor),
    accentColor: color(data.accentColor),
    heroImageUrl: clean(data.heroImageUrl),
    heroTitle: clean(data.heroTitle),
    heroSubtitle: clean(data.heroSubtitle),
    heroDescription: clean(data.heroDescription),
    heroButtonLabel: clean(data.heroButtonLabel),
  };
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Darken pale brand colors for text and white button labels.
function readableOnWhite(hex: string) {
  let result = hex;
  while (luminance(result) > 0.17) {
    result =
      "#" +
      [1, 3, 5]
        .map((i) =>
          Math.floor(parseInt(result.slice(i, i + 2), 16) * 0.93)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
  }
  return result;
}
function readableOnDark(hex: string) {
  let result = hex;
  while (luminance(result) < 0.45) {
    result =
      "#" +
      [1, 3, 5]
        .map((i) => {
          const channel = parseInt(result.slice(i, i + 2), 16);
          return Math.ceil(channel + (255 - channel) * 0.12)
            .toString(16)
            .padStart(2, "0");
        })
        .join("");
  }
  return result;
}

type BrandStyle = CSSProperties & Record<`--${string}`, string>;

export function presentationStyle(
  profile: Partial<ShopPresentation> = {},
  dark = false,
): BrandStyle {
  const values = presentationOf(profile);
  const preset = storefrontPresets[values.storefrontPreset];
  const brand = values.brandColor ?? preset.brandColor;
  const primary = dark ? readableOnDark(brand) : readableOnWhite(brand);
  const label = dark ? "#101820" : "#ffffff";
  const accent = values.accentColor ?? preset.accentColor;
  return {
    "--primary": primary,
    "--primary-foreground": label,
    "--ring": primary,
    "--accent": accent,
    "--accent-foreground": luminance(accent) > 0.179 ? "#000000" : "#ffffff",
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": label,
    "--home-ink": "#192832",
    "--home-muted": "#55636c",
    "--home-border": "#e1e6e8",
    "--home-brand": primary,
    "--home-accent": accent,
    "--home-tint": "color-mix(in srgb, " + accent + " 22%, white)",
  };
}
