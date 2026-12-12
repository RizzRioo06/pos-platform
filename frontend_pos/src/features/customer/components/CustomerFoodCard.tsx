import { Award, Coffee, Plus } from "lucide-react";
import { useState } from "react";
import type { MenuItem } from "../../../types/domain";
import { useLanguage } from "../../../contexts/LanguageContext";
import { formatCurrency } from "../../../utils/format";
import {
  getMenuItemDescription,
  getMenuItemName,
  resolveCustomerImageUrl,
} from "../customerTypes";
import type { MenuViewMode } from "../../../shared/ui/MenuViewToggle";

interface CustomerFoodCardProps {
  shopName?: string;
  item: MenuItem;
  onAddToCart: (item: MenuItem) => void;
  onClick: () => void;
  isSpecial?: boolean;
  viewMode?: MenuViewMode;
  displayPrice?: number;
}

export function CustomerFoodCard({
  shopName = "Your shop",
  item,
  onAddToCart,
  onClick,
  isSpecial,
  viewMode = "grid",
  displayPrice,
}: CustomerFoodCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const { language } = useLanguage();
  const available = item.isAvailable !== false && item.isActive !== false;
  const trackedStock =
    item.hasStockTracking && item.stock != null ? Number(item.stock) : null;
  const inStock = trackedStock == null || trackedStock > 0;
  const name = getMenuItemName(item, language);
  const description = getMenuItemDescription(item, language);
  const imageUrl = resolveCustomerImageUrl(item.imageUrl);

  if (viewMode === "list") {
    return (
      <article
        className={`cursor-pointer rounded-xl border bg-card p-4 shadow-sm transition-transform active:scale-[0.99] ${
          isSpecial ? "border-amber-300" : "border-border"
        }`}
        onClick={onClick}
      >
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-semibold">{name}</h3>
              {isSpecial && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  <Award className="h-3 w-3" />
                  Special
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-primary">
                {formatCurrency(Number(displayPrice ?? item.price))}
              </span>
              <span
                className={
                  !available || !inStock
                    ? "font-medium text-destructive"
                    : "font-medium text-success"
                }
              >
                {!inStock ? "Out of stock" : available ? "Available" : "Unavailable"}
              </span>
              <span className="text-muted-foreground">
                {trackedStock == null ? "Stock: Not tracked" : `Stock: ${trackedStock}`}
              </span>
            </div>
          </div>
          {available && inStock && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddToCart(item);
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
              aria-label={`Add ${name} to cart`}
            >
              <Plus className="h-5 w-5" />
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <article
      className={`cursor-pointer overflow-hidden rounded-xl border shadow-sm transition-transform active:scale-[0.99] ${
        isSpecial
          ? "border-amber-300 bg-gradient-to-b from-amber-50 to-card"
          : "border-border bg-card"
      }`}
      onClick={onClick}
    >
      <div className="p-3 pb-0">
        <div className="relative aspect-[1.18] overflow-hidden rounded-2xl bg-muted">
          {isSpecial && (
            <div className="absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 px-2 py-1 text-xs font-bold text-amber-900 shadow-md">
              <Award className="h-3.5 w-3.5" />
              Special
            </div>
          )}
          {imageUrl && !imageFailed ? (
            <img
              src={imageUrl}
              alt={name}
              loading="lazy"
              decoding="async"
              width={320}
              height={270}
              className="h-full w-full object-cover"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-secondary/30 to-muted text-primary">
              <Coffee className="h-8 w-8" />
              <span className="text-xs font-medium">{shopName}</span>
            </div>
          )}
          {(!available || !inStock) && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <span className="rounded-full bg-destructive px-3 py-1 text-sm text-destructive-foreground">
                {inStock ? "Unavailable" : "Sold out"}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3 px-4 py-4">
        <div>
          <h3 className="line-clamp-1 text-[15px] font-semibold text-foreground">
            {name}
          </h3>
          <p className="mt-1 line-clamp-2 min-h-9 text-xs leading-4 text-muted-foreground">
            {description || "Freshly prepared tea shop favorite"}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-base font-bold text-primary">
              {formatCurrency(Number(displayPrice ?? item.price))}
            </p>
            {trackedStock != null && (
              <p className={`text-xs ${trackedStock <= 5 ? "text-destructive" : "text-muted-foreground"}`}>
                {trackedStock} left
              </p>
            )}
          </div>
          {available && inStock && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddToCart(item);
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm"
              aria-label={`Add ${name} to cart`}
            >
              <Plus className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
