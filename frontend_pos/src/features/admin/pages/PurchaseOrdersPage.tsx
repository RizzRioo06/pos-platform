import { MAX_PRODUCT_UNITS } from "../catalog";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  getStockPlan,
  listTrackedProducts,
  type TrackedProduct,
} from "../../../api/productStockApi";
import { buildReorder, purchaseLineLimit } from "../lib/replenishment";
import { suggestedUnits } from "../lib/productStock";
import { listSuppliers, type Supplier } from "../../../api/supplierApi";
import {
  createPurchase,
  listPurchases,
  closePurchase,
  receivePurchase,
  type Purchase,
  type PurchaseLine,
} from "../../../api/purchaseApi";
import { getErrorMessage } from "../../../utils/errors";
import { formatCurrency } from "../../../utils/format";

const field = "mt-1 block w-full min-w-0 rounded-lg border border-border bg-background p-2 text-sm";
const secondary =
  "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const primary =
  "rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const labels = {
  OPEN: "Open",
  PARTIAL: "Partially received",
  RECEIVED: "Received",
  CLOSED: "Closed",
};
const referenceProps = {
  required: true,
  maxLength: 64,
  pattern: "[a-zA-Z0-9][a-zA-Z0-9._\\/\\-]*",
  title:
    "Start with a letter or digit. Use letters, numbers, dots, slashes, underscores or hyphens.",
};
type Draft = { item: TrackedProduct; quantity: string; cost: string };
function NewPurchase({
  selection,
  coverage,
  onSaved,
  onCancel,
}: {
  selection: string | null;
  coverage: string | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [items, setItems] = useState<TrackedProduct[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [lines, setLines] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const loadProducts = async () => {
      if (!selection) return { products: await listTrackedProducts(), draft: null };
      const { products } = await getStockPlan();
      return { products, draft: buildReorder(products, selection, coverage) };
    };
    Promise.all([loadProducts(), listSuppliers()])
      .then(([{ products, draft }, contacts]) => {
        if (!active) return;
        const available = contacts.filter((s) => s.isActive);
        setItems(products);
        setSuppliers(available);
        if (selection && !draft) {
          setError(
            "This selection is no longer eligible for one purchase. Check stock and suppliers in Planning.",
          );
        }
        if (draft) {
          setLines(draft.lines);
          if (available.some((s) => s.id === draft.supplierId)) setSupplierId(draft.supplierId);
        }
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Could not load products and suppliers."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selection, coverage]);
  const change = (id: string, update: Partial<Pick<Draft, "quantity" | "cost">>) =>
    setLines((rows) => rows.map((line) => (line.item.id === id ? { ...line, ...update } : line)));
  const total =
    lines.reduce(
      (sum, line) => sum + Math.round(Number(line.cost) * 100) * Number(line.quantity),
      0,
    ) / 100;
  return (
    <form
      className="rounded-xl border border-border bg-card p-5 text-sm"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !lines.length) return;
        const data = new FormData(event.currentTarget);
        setBusy(true);
        try {
          await createPurchase(
            String(data.get("supplier")),
            String(data.get("reference")),
            lines.map((line) => ({
              menuItemId: line.item.id,
              sku: line.item.sku ?? null,
              quantity: Number(line.quantity),
              unitCost: Number(line.cost),
              ...(selection
                ? {
                    expected: {
                      stock: line.item.stock,
                      initialStock: line.item.initialStock,
                      updatedAt: line.item.updatedAt,
                      onOrder: line.item.onOrder,
                    },
                  }
                : {}),
            })),
          );
          toast.success("Purchase order saved");
          onSaved();
        } catch (err) {
          setError(getErrorMessage(err, "Check existing orders before trying again."));
          setBusy(false);
        }
      }}
    >
      <fieldset className="space-y-4" disabled={busy}>
        <legend className="text-base font-semibold">New purchase order</legend>
        <p className="text-muted-foreground">
          Internal record only. Stock increases when you receive a delivery.
        </p>
        {selection && (
          <p className="text-muted-foreground">
            {coverage && lines.length > 0 && (
              <>
                Forecast for {coverage} days plus known delivery time. Check quantities if changing
                supplier.{" "}
              </>
            )}
            Review quantities and latest receipt costs before saving.{" "}
            <Link className="underline" to="/admin/product-stock?plan=1">
              Back to planning
            </Link>
          </p>
        )}
        {loading ? (
          <p>Loading…</p>
        ) : !suppliers.length || !items.length ? (
          <p>
            Choose an active{" "}
            <Link to="/admin/suppliers" className="underline">
              supplier
            </Link>{" "}
            and enable{" "}
            <Link className="underline" to="/admin/menu">
              product stock tracking
            </Link>{" "}
            before creating an order.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Supplier
                <select
                  className={field}
                  required
                  name="supplier"
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                >
                  <option value="" disabled>
                    Choose supplier
                  </option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Purchase number
                <input
                  className={field}
                  {...referenceProps}
                  name="reference"
                  placeholder="PO-001"
                />
              </label>
            </div>
            <label className="block">
              Add product
              <select
                value=""
                className={field}
                disabled={lines.length >= purchaseLineLimit}
                onChange={(e) => {
                  const item = items.find((row) => row.id === e.target.value);
                  if (item) setLines([...lines, { item, quantity: "1", cost: "" }]);
                }}
              >
                <option value="">Choose a tracked product or variant</option>
                {items
                  .filter((i) => !lines.some((row) => row.item.id === i.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nameEn} {item.sku}
                    </option>
                  ))}
              </select>
            </label>
            {lines.map(({ item, quantity, cost }) => (
              <div
                key={item.id}
                className="grid grid-cols-2 items-end gap-3 border-t border-border pt-3 sm:grid-cols-[1fr_6rem_8rem_auto]"
              >
                <p className="col-span-2 break-words sm:col-span-1">
                  {item.nameEn}
                  <span className="block font-mono text-xs">{item.sku}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.stock} on hand · {item.onOrder} on order
                    {item.initialStock ? " · Target " + item.initialStock : ""}
                  </span>
                  {!!suggestedUnits(item) && Number(quantity) !== suggestedUnits(item) && (
                    <button
                      type="button"
                      className="text-xs text-primary underline"
                      onClick={() => change(item.id, { quantity: String(suggestedUnits(item)) })}
                    >
                      Use {suggestedUnits(item)} to reach target
                    </button>
                  )}
                </p>
                <label>
                  Units
                  <input
                    className={field}
                    required
                    type="number"
                    min={1}
                    max={MAX_PRODUCT_UNITS}
                    step={1}
                    value={quantity}
                    onChange={(e) => change(item.id, { quantity: e.target.value })}
                  />
                </label>
                <label>
                  Unit cost
                  <input
                    className={field}
                    required
                    type="number"
                    min={0}
                    step="0.01"
                    max={99999999.99}
                    value={cost}
                    onChange={(e) => change(item.id, { cost: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className={secondary}
                  onClick={() => setLines(lines.filter((row) => row.item.id !== item.id))}
                >
                  Remove
                </button>
              </div>
            ))}
            <p className="font-semibold">
              Order total ·{" "}
              {lines.some((line) => !line.cost.trim())
                ? "Enter missing costs"
                : formatCurrency(total)}
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button className={primary} disabled={!lines.length}>
            Save purchase order
          </button>
          <button className={secondary} type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function OrderCard({
  order,
  expanded,
  reload,
}: {
  order: Purchase;
  expanded: boolean;
  reload: () => void;
}) {
  const [receiving, setReceiving] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = order.status === "OPEN" || order.status === "PARTIAL";
  const outstanding = order.lines.reduce((n, line) => n + line.quantity - line.received, 0);
  const submit = async (line?: PurchaseLine, data?: FormData) => {
    if (busy) return;
    setBusy(true);
    try {
      if (line && data) {
        const result = await receivePurchase(
          line,
          String(data.get("reference")),
          Number(data.get("quantity")),
        );
        toast.success(result.duplicate ? "Already received" : "Delivery recorded");
      } else {
        await closePurchase(order);
        toast.success("Outstanding balance closed");
      }
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err, "Check delivery history before trying again."));
      setBusy(false);
    }
  };
  return (
    <details open={expanded} className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer break-words font-semibold">
        {order.reference} · {order.supplierName}
        <span className="ml-2 inline-block rounded-full bg-muted px-3 py-1 text-xs">
          {labels[order.status]}
        </span>
        <span className="mt-1 block text-sm font-normal text-muted-foreground">
          {new Date(order.createdAt).toLocaleDateString()} · {formatCurrency(Number(order.total))} ·{" "}
          {order.lines.length} lines{active ? " · " + outstanding + " units due" : ""}
        </span>
      </summary>
      {order.lines.map((line) => {
        const due = line.quantity - line.received;
        return (
          <div key={line.id} className="mt-4 space-y-2 border-t border-border pt-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="break-words font-medium">
                  {line.itemName} {line.sku}
                </p>
                <p>
                  {line.received} of {line.quantity} received ·{" "}
                  {formatCurrency(Number(line.unitCost))} each
                  {due > 0 ? " · " + due + (active ? " due" : " cancelled") : ""}
                </p>
              </div>
              {active && due > 0 && (
                <button
                  className={secondary}
                  disabled={busy || confirm}
                  onClick={() => setReceiving(receiving === line.id ? undefined : line.id)}
                >
                  {receiving === line.id ? "Cancel" : "Receive"}
                </button>
              )}
            </div>
            {line.receipts.map((row) => (
              <p className="text-xs text-muted-foreground" key={row.reference}>
                {row.reference} · +{row.quantity} · {new Date(row.createdAt).toLocaleString()}
              </p>
            ))}
            {receiving === line.id && (
              <form
                className="flex flex-wrap items-end gap-3 rounded-lg bg-muted p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit(line, new FormData(e.currentTarget));
                }}
              >
                <label>
                  Delivery reference
                  <input
                    className={field}
                    {...referenceProps}
                    name="reference"
                    placeholder="INV-001"
                  />
                </label>
                <label>
                  Units received
                  <input
                    className={field}
                    name="quantity"
                    required
                    type="number"
                    min={1}
                    max={due}
                    step={1}
                  />
                </label>
                <button className={primary} disabled={busy}>
                  Record delivery
                </button>
                <p className="w-full text-xs">
                  Use a new reference for each shipment. Keep the same reference when retrying.
                </p>
              </form>
            )}
          </div>
        );
      })}
      {active && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          {confirm && (
            <>
              <span>
                Cancel the remaining {outstanding} units? Received stock stays in the catalog.
              </span>
              <button className={primary} disabled={busy} onClick={() => void submit()}>
                Confirm closure
              </button>
            </>
          )}
          <button
            className={secondary}
            disabled={busy || !!receiving}
            onClick={() => setConfirm(!confirm)}
          >
            {confirm ? "Keep open" : "Close remaining balance"}
          </button>
        </div>
      )}
    </details>
  );
}

export default function PurchaseOrdersPage() {
  const [params, setParams] = useSearchParams();
  const selection = params.get("reorder") ?? params.get("product");
  const coverage = params.has("reorder") ? params.get("coverage") : null;
  const [expanded, setExpanded] = useState<string>();
  const [orders, setOrders] = useState<Purchase[]>([]);
  const [creating, setCreating] = useState(false);
  const [pages, setPages] = useState<string[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    listPurchases(pages[pages.length - 1])
      .then((result) => {
        if (active) {
          setOrders(result.orders);
          setNext(result.nextCursor);
        }
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err, "Unable to load purchases."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pages]);
  const reload = (orderId?: string) => {
    setExpanded(orderId);
    setPages([...pages]);
  };
  const endDraft = () => {
    setCreating(false);
    if (selection) setParams({}, { replace: true });
  };
  const drafting = creating || !!selection;
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Purchase orders</h1>
        <div className="flex gap-2">
          <button disabled={loading} className={secondary} onClick={() => reload()}>
            Refresh
          </button>
          <button className={primary} disabled={drafting} onClick={() => setCreating(true)}>
            New purchase order
          </button>
        </div>
      </div>
      {drafting && (
        <NewPurchase
          key={JSON.stringify([selection, coverage])}
          coverage={coverage}
          selection={selection}
          onSaved={() => {
            endDraft();
            setPages([]);
          }}
          onCancel={endDraft}
        />
      )}
      {loading ? (
        <p role="status">Loading orders…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          {!orders.length && (
            <p className="rounded-xl border border-border p-6 text-muted-foreground">
              No purchase orders yet. Add a supplier and tracked products to get started.
            </p>
          )}
          {orders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              expanded={expanded === order.id}
              reload={() => reload(order.id)}
            />
          ))}
          {(next || pages.length > 0) && (
            <div className="flex justify-end gap-2">
              <button
                disabled={!pages.length}
                className={secondary}
                onClick={() => setPages(pages.slice(0, -1))}
              >
                Newer
              </button>
              <button
                disabled={!next}
                className={secondary}
                onClick={() => next && setPages([...pages, next])}
              >
                Older
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
