import { useEffect, useRef, useState } from "react";
import {
  closeUnacceptedKitchenReprint,
  getKitchenReprintIntent,
  previewKitchenReprint,
  submitKitchenReprint,
  type KitchenReprintPreview,
  type PrintJob,
} from "../../../api/printJobApi";
import type { Order } from "../../../types/domain";
import { KitchenReprintIntents } from "../../../utils/kitchenReprintIntent";
import { getPrinterSettings } from "../../../utils/printerSettings";
import { getErrorMessage } from "../../../utils/errors";
import { formatDate, formatTime } from "../../../utils/format";

interface Props {
  scope: string;
  label: string;
  orders: Order[];
  latestOrderId: string;
  intents: KitchenReprintIntents;
  onClose: () => void;
  onQueued: (job: PrintJob) => void;
}

export function KitchenReprintDialog({
  scope,
  label,
  orders,
  latestOrderId,
  intents,
  onClose,
  onQueued,
}: Props) {
  const [initial] = useState(() => {
    try {
      return { pending: intents.pending(scope), error: "" };
    } catch (error) {
      return {
        pending: null,
        error: getErrorMessage(error, "Unable to read the pending reprint intent"),
      };
    }
  });
  const [pending, setPending] = useState(initial.pending);
  const [selected, setSelected] = useState(
    initial.pending?.preview.orders.map((order) => order.id) ?? [latestOrderId],
  );
  const [preview, setPreview] = useState<KitchenReprintPreview | null>(
    initial.pending?.preview ?? null,
  );
  const [sameSeating, setSameSeating] = useState(
    initial.pending?.request.sameSeatingConfirmed ?? false,
  );
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initial.error);
  const [refresh, setRefresh] = useState(0);
  const mounted = useRef(true);
  const actionInFlight = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (pending || initial.error) return;
    let active = true;
    setPreview(null);
    setConfirmed(false);
    setLoading(true);
    setError("");
    previewKitchenReprint(selected)
      .then((value) => {
        if (active) setPreview(value);
      })
      .catch((error) => {
        if (active) setError(getErrorMessage(error, "Unable to review kitchen items"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected, pending, refresh, initial.error]);

  const send = async () => {
    if (
      actionInFlight.current ||
      intents.busy(scope) ||
      !preview ||
      !confirmed ||
      (!pending && preview.orders.length > 1 && !sameSeating)
    )
      return;
    actionInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const settings = getPrinterSettings();
      const job = await intents.submit(
        scope,
        {
          sameSeatingConfirmed: sameSeating,
          paperSize: settings.paperSize,
          kitchenLanguage: settings.kitchenLanguage,
        },
        preview,
        submitKitchenReprint,
      );
      if (job && mounted.current) onQueued(job);
    } catch (error) {
      if (mounted.current) {
        setPending(intents.pending(scope));
        setError(
          getErrorMessage(
            error,
            "The response is uncertain. Check status or retry this same intent; do not start another reprint.",
          ),
        );
      }
    } finally {
      actionInFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const checkStatus = async () => {
    if (!pending || actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const job = await getKitchenReprintIntent(pending.request.intentId);
      if (job) {
        intents.resolve(scope, pending.request.intentId);
        if (mounted.current) onQueued(job);
        return;
      }
      const updated = await previewKitchenReprint(pending.preview.orders.map((order) => order.id));
      intents.refresh(scope, updated);
      if (mounted.current) {
        setPending(intents.pending(scope));
        setPreview(updated);
        setConfirmed(false);
      }
    } catch (error) {
      if (mounted.current)
        setError(getErrorMessage(error, "Unable to resolve this reprint intent"));
    } finally {
      actionInFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const closePending = async () => {
    if (
      !pending ||
      actionInFlight.current ||
      !window.confirm(
        "Resolve this request without sending another ticket? An already accepted ticket will be left unchanged; an unaccepted request will be closed so a late retry cannot print it.",
      )
    )
      return;
    actionInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const job = await closeUnacceptedKitchenReprint(pending.request);
      intents.resolve(scope, pending.request.intentId);
      if (mounted.current) onQueued(job);
    } catch (error) {
      if (mounted.current)
        setError(getErrorMessage(error, "Unable to close this unaccepted request"));
    } finally {
      actionInFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="kitchen-reprint-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-xl"
      >
        <h2 id="kitchen-reprint-title" className="text-lg font-semibold">
          Review kitchen reprint — {label}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Table numbers can be reused. Select only orders for this seating. A reprint sends every
          listed item again; added items already have their own kitchen tickets.
        </p>
        {pending && (
          <p role="status" className="mt-3 rounded-lg bg-warning/10 p-3 text-sm">
            A previous request is retained. Retrying uses the same intent, even if that ticket is
            already queued or printed. Its orders may differ from the current table. Intent:{" "}
            {pending.request.intentId}
          </p>
        )}
        {!pending && (
          <fieldset disabled={busy} className="mt-4 space-y-2">
            <legend className="font-medium">Choose source orders</legend>
            {orders.map((order) => (
              <label
                key={order.id}
                className="flex gap-2 rounded-lg border border-border p-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(order.id)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSameSeating(false);
                    setConfirmed(false);
                    setSelected((previous) =>
                      checked ? [...previous, order.id] : previous.filter((id) => id !== order.id),
                    );
                  }}
                />
                <span>
                  {order.orderNumber || order.id} · {formatDate(order.createdAt || "")}{" "}
                  {formatTime(order.createdAt || "")} · {order.paymentStatus}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {loading && (
          <p role="status" className="mt-3">
            Loading authoritative item review…
          </p>
        )}
        {preview && (
          <div className="mt-4 space-y-3">
            <p className="font-semibold">
              {preview.orders.reduce((sum, order) => sum + (order.items?.length ?? 0), 0)} item
              lines from {preview.orders.length} order(s)
            </p>
            {preview.orders.map((order) => (
              <div key={order.id} className="rounded-lg border border-border p-3">
                <p className="font-medium">
                  {order.orderNumber || order.id} ·{" "}
                  {order.table?.name || order.tableNumber || label}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(order.createdAt || "")} {formatTime(order.createdAt || "")} ·{" "}
                  {order.paymentStatus}
                </p>
                {order.orderNote && <p className="text-sm">Order note: {order.orderNote}</p>}
                <ul className="mt-2 space-y-2 text-sm">
                  {order.items?.map((item) => (
                    <li key={item.id}>
                      <span className="font-medium">
                        {item.quantity} × {item.menuItem?.nameEn || item.manualName || item.name}
                      </span>
                      {item.modifiers?.map((modifier) => (
                        <p key={modifier.id} className="pl-4">
                          {modifier.modifierOption?.modifierGroup?.nameEn}:{" "}
                          {modifier.modifierOption?.nameEn}
                        </p>
                      ))}
                      {item.addOns?.map((addOn) => (
                        <p key={addOn.id} className="pl-4">
                          + {addOn.addOn?.nameEn}
                        </p>
                      ))}
                      {item.customerNote && <p className="pl-4">Note: {item.customerNote}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {preview && preview.orders.length > 1 && (
          <label className="mt-3 flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={sameSeating}
              disabled={busy || Boolean(pending)}
              onChange={(event) => setSameSeating(event.target.checked)}
            />
            I verified that all selected orders belong to the same seating or delivery session.
          </label>
        )}
        <label className="mt-3 flex gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={busy || !preview}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          I checked the table, order IDs, quantities, and every item listed above and want to
          reprint them.
        </label>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {pending && (
            <button
              type="button"
              onClick={closePending}
              disabled={busy}
              className="rounded-lg border border-border px-4 py-2"
            >
              Resolve without another ticket
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-border px-4 py-2"
          >
            Close
          </button>
          {pending ? (
            <button
              type="button"
              onClick={checkStatus}
              disabled={busy}
              className="rounded-lg border border-border px-4 py-2"
            >
              Check status / refresh review
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRefresh((value) => value + 1)}
              disabled={busy || loading || !selected.length}
              className="rounded-lg border border-border px-4 py-2"
            >
              Refresh review
            </button>
          )}
          <button
            type="button"
            onClick={send}
            disabled={
              busy ||
              loading ||
              !preview ||
              !confirmed ||
              (preview.orders.length > 1 && !sameSeating) ||
              Boolean(initial.error)
            }
            className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Waiting…" : pending ? "Retry this reprint request" : "Confirm kitchen reprint"}
          </button>
        </div>
      </section>
    </div>
  );
}
