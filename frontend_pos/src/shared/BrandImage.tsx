import type { ComponentPropsWithoutRef } from "react";
import { PRODUCT_IDENTITY } from "../config/product";

type Props = Omit<ComponentPropsWithoutRef<"img">, "src" | "onError"> & {
  src?: string | null;
  fallback?: string | null;
  alt: string;
};

export function BrandImage({ src, fallback = PRODUCT_IDENTITY.logoUrl, alt, ...props }: Props) {
  const source = src || fallback;
  if (!source) return null;
  return (
    <img
      {...props}
      key={source}
      alt={alt}
      src={source}
      onError={({ currentTarget }) => {
        if (fallback && currentTarget.getAttribute("src") !== fallback) {
          currentTarget.src = fallback;
        } else {
          currentTarget.hidden = true;
        }
      }}
    />
  );
}
