import { MAX_PRODUCT_UNITS } from "../catalog";
import { Link } from "react-router-dom";
import { listSuppliers, type Supplier } from "../../../api/supplierApi";
import { formatCurrency } from "../../../utils/format";
import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { receiveStock } from "../../../api/menuApi";
import type { MenuItem } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";

interface Props {
  item: MenuItem;
  name: string;
  onClose: () => void;
  onSaved: (updated: MenuItem) => void;
}

export function ReceiveStockDialog({ item, name, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reference, setReference] = useState("");
  const [quantity, setQuantity] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [unitCost, setUnitCost] = useState("");
  useEffect(() => {
    let active = true;
    listSuppliers()
      .then((rows) => {
        if (active) setSuppliers(rows.filter((row) => row.isActive));
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const save = async () => {
    if (busy) return;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(reference.trim())) {
      setError(
        "Use a delivery number beginning with a letter or digit. Only letters, digits, dots, slashes, underscores and hyphens are allowed.",
      );
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await receiveStock(
        item,
        reference.trim(),
        Number(quantity),
        supplierId || null,
        unitCost === "" ? null : Number(unitCost),
      );
      toast.success(
        (result.duplicate ? "Already received" : "Stock received") +
          " · " +
          result.item.stock +
          " on hand",
      );
      onSaved(result.item);
    } catch (err) {
      setError(getErrorMessage(err, "Could not confirm receipt. Retry with the same reference."));
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      aria-labelledby="receive-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/45"
    >
      <h2 id="receive-title" className="text-lg font-semibold">
        Receive stock
      </h2>
      <p className="mt-2 break-words font-medium">{name}</p>
      <p className="mb-5 break-all text-sm text-muted-foreground">
        {item.sku && item.sku + " · "}
        {item.stock} on hand when opened
      </p>
      <p className="mb-3 text-sm text-muted-foreground">
        For an existing order, receive through{" "}
        <Link className="text-primary underline" to="/admin/purchase-orders">
          Purchase orders
        </Link>{" "}
        to update its balance.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy} className="space-y-4 text-sm">
          <label className="block font-medium">
            Supplier (optional)
            <select
              disabled={!suppliers?.length}
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
            >
              <option value="">
                {!suppliers && !loadFailed ? "Loading suppliers…" : "No supplier"}
              </option>
              {suppliers?.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          {loadFailed && (
            <p role="alert" className="text-xs text-destructive">
              Could not load suppliers. Reopen this form to retry or continue without one.
            </p>
          )}
          {suppliers?.length === 0 && (
            <p className="text-xs text-muted-foreground">Add suppliers under Stock → Suppliers.</p>
          )}
          <label className="block font-medium">
            Delivery reference
            <input
              autoFocus
              required
              maxLength={64}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. INV-123"
              className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Use a unique reference per delivery, including a supplier prefix if invoice numbers
            overlap. Keep it for retries.
          </p>
          <label className="block font-medium">
            Units received
            <input
              type="number"
              required
              min={1}
              step={1}
              max={MAX_PRODUCT_UNITS}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
            />
          </label>
          <label className="block font-medium">
            Cost per unit (optional)
            <input
              type="number"
              min={0}
              max={99999999.99}
              step="0.01"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
            />
          </label>
          {quantity && unitCost && (
            <p className="text-sm">
              Delivery cost · {formatCurrency(Number(quantity) * Number(unitCost))}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Adds units to the latest count. The restock target stays the same.
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg border border-border px-4 py-2"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
            >
              {busy ? "Saving…" : "Receive stock"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
