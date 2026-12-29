import type { Dispatch, SetStateAction } from "react";
import { Link } from "react-router-dom";
import { StockInputs } from "../../../shared/ui/StockInputs";
import type { MenuItemDetails } from "../../../types/domain";
import { MAX_PRODUCT_UNITS, productInputs } from "../catalog";
import { variantLabel, type MenuFormValues } from "../catalogEditor";

interface Props {
  formValues: MenuFormValues;
  setFormValues: Dispatch<SetStateAction<MenuFormValues>>;
  editingItem: MenuItemDetails | null;
  variant: boolean;
}

export function CatalogProductFields({ formValues, setFormValues, editingItem, variant }: Props) {
  const { codes } = formValues;
  const setCodes = (next: MenuFormValues["codes"]) =>
    setFormValues((prev) => ({ ...prev, codes: next }));
  return (
    <>
      <details
        className="rounded-lg border border-border p-3"
        open={
          !!editingItem?.sku ||
          !!codes.productCode ||
          (formValues.hasStockTracking && !codes.sendToKitchen)
        }
      >
        <summary className="cursor-pointer text-sm font-semibold">
          SKU, barcode and variants
        </summary>
        <p className="my-2 text-xs text-muted-foreground">
          Create one item per variant. Share a product code across sizes and colors. Give each
          variant a unique SKU and enable stock tracking.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {productInputs.map(([key, label, limit]) => (
            <label key={key} className="text-sm">
              {label}
              <input
                type="text"
                maxLength={limit}
                value={codes[key]}
                readOnly={variant && key === "productCode"}
                autoComplete="off"
                onChange={(event) => setCodes({ ...codes, [key]: event.target.value })}
                className="mt-1 block w-full rounded-lg border border-border bg-background p-2 read-only:bg-muted"
              />
            </label>
          ))}
        </div>
        {formValues.nameEn.trim() && (codes.variantColor.trim() || codes.variantSize.trim()) && (
          <p className="mt-3 break-words text-sm text-muted-foreground">
            Receipt name ·{" "}
            <strong className="text-foreground">
              {variantLabel(formValues.nameEn, codes.variantColor, codes.variantSize)}
            </strong>
          </p>
        )}
      </details>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={codes.sendToKitchen}
          onChange={(event) => setCodes({ ...codes, sendToKitchen: event.target.checked })}
        />
        Send to kitchen
      </label>

      <StockInputs
        maxUnits={MAX_PRODUCT_UNITS}
        hasStockTracking={formValues.hasStockTracking}
        onStockTrackingChange={(value) =>
          setFormValues((prev) => ({
            ...prev,
            hasStockTracking: value,
          }))
        }
        stock={formValues.stock}
        onStockChange={(value) =>
          setFormValues((prev) => ({
            ...prev,
            stock: value,
          }))
        }
        initialStock={formValues.initialStock}
        onInitialStockChange={(value) =>
          setFormValues((prev) => ({
            ...prev,
            initialStock: value,
          }))
        }
      />

      {editingItem?.hasStockTracking && (
        <Link
          className="block text-sm font-medium text-primary underline"
          to={"/admin/product-stock?history=" + editingItem.id}
        >
          View stock movements
        </Link>
      )}
      {!!editingItem?.stockHistory?.length && (
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Recent manual stock changes
          </summary>
          <ol className="mt-2 divide-y divide-border">
            {editingItem.stockHistory.map((change) => (
              <li key={change.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="break-all">
                    {change.action === "STOCK_RECEIVED"
                      ? "Received · " + change.reference
                      : change.action === "RESTOCKED"
                        ? "Restocked"
                        : "Adjusted"}{" "}
                    · {change.actor}
                  </p>
                  <time className="text-xs text-muted-foreground" dateTime={change.createdAt}>
                    {new Date(change.createdAt).toLocaleString()}
                  </time>
                </div>
                <span className="font-medium tabular-nums">
                  {change.before ?? "Untracked"} → {change.after ?? "Untracked"}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
