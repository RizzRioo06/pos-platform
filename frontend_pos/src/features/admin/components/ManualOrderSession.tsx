import { type ComponentType, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { authStorage } from "../../../api/client";
import { createManualOrder } from "../../../api/orderApi";
import { useOnline } from "../../../shared/useOnline";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";
import {
  forgetIntent,
  readIntent,
  saveIntent,
  wasRejected,
  type ManualOrderIntent,
  type Recovery,
} from "../manualOrderRecovery";

interface Props {
  slot: string;
  token: string;
  editor: ComponentType<ManualOrderEditorProps>;
}

export interface ManualOrderEditorProps {
  submitting: boolean;
  online: boolean;
  onSubmit: (intent: ManualOrderIntent) => Promise<void>;
}

// Check recovery before mounting the editor or loading today's catalog. The API
// can resolve an accepted key even if the original table or item is unavailable.
export function ManualOrderSession({ slot, token, editor: Editor }: Props) {
  const online = useOnline();
  const navigate = useNavigate();
  const active = useRef(false);
  const sending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [recovery, setRecovery] = useState<Recovery>();
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState("");
  const [confirmedPath, setConfirmedPath] = useState("");

  useEffect(() => {
    active.current = true;
    let cancelled = false;
    void readIntent(slot, token).then((record) => {
      if (!cancelled) setRecovery(record);
    });
    return () => {
      active.current = false;
      cancelled = true;
    };
  }, [slot, token]);

  async function submit(intent: ManualOrderIntent) {
    if (sending.current || !online || confirmedPath) return;
    if (authStorage.getToken() !== token) {
      toast.error("Your login changed. Refresh and check Orders before continuing.");
      return;
    }
    sending.current = true;
    setSubmitting(true);
    setFailure("");
    let persisted = false;
    let destination = "";
    try {
      persisted =
        recovery && recovery !== "review"
          ? recovery.persisted
          : await saveIntent(slot, token, intent);
      if (!active.current) return;
      if (authStorage.getToken() !== token || window.navigator.onLine === false) {
        throw new Error("Reconnect with the original staff login.");
      }
      const order = await createManualOrder(intent.payload, intent.key);
      if (!order?.id) throw new Error("Missing order confirmation.");
      if (!active.current) return;
      forgetIntent(slot);
      destination = "/admin/order-detail?orderId=" + encodeURIComponent(order.id);
      setConfirmedPath(destination);
    } catch (error) {
      if (!active.current) return;
      if (!recovery && wasRejected(error)) {
        forgetIntent(slot);
        toast.error(getErrorMessage(error, "Check the order and try again."));
        return;
      }
      setChecked(false);
      setFailure(getErrorMessage(error, "No confirmation received."));
      setRecovery({ intent, persisted });
    } finally {
      if (!destination) {
        sending.current = false;
        if (active.current) setSubmitting(false);
      }
    }
    if (destination) {
      toast.success("Order confirmed");
      navigate(destination);
    }
  }

  if (confirmedPath)
    return (
      <p role="status">
        Order confirmed.{" "}
        <a className="underline" href={confirmedPath}>
          View order
        </a>
      </p>
    );
  if (recovery === undefined) return <p role="status">Checking previous order…</p>;
  if (!recovery) return <Editor online={online} submitting={submitting} onSubmit={submit} />;
  const pending = recovery === "review" ? null : recovery.intent;
  return (
    <section
      aria-labelledby="recovery-title"
      className="mx-auto max-w-xl space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <h1 id="recovery-title" className="text-xl font-semibold">
        Check the previous order
      </h1>
      <p role="alert" className="text-sm">
        The last request may already have created an order. Check Orders before starting another
        sale.
      </p>
      {pending ? (
        <>
          <div className="space-y-2 rounded-lg bg-muted p-4 text-sm">
            <p className="text-muted-foreground">{new Date(pending.startedAt).toLocaleString()}</p>
            <ul className="max-h-48 overflow-auto">
              {pending.lines.map((line, index) => (
                <li className="break-words" key={index}>
                  {line}
                </li>
              ))}
            </ul>
            <p className="font-semibold">Original total · {formatCurrency(pending.total)}</p>
          </div>
          <p className="text-sm text-muted-foreground">
            Retry sends the unchanged request with the same reference. If it already succeeded, the
            register will open that order.
          </p>
          {failure && (
            <p role="status" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          {recovery !== "review" && !recovery.persisted && (
            <p className="text-sm text-destructive">
              Recovery is only available on this open screen. Keep it open until confirmed.
            </p>
          )}
          <button
            type="button"
            disabled={!online || submitting}
            onClick={() => void submit(pending)}
            className="min-h-11 w-full rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50"
          >
            {submitting ? "Checking order…" : online ? "Retry same order" : "Reconnect to retry"}
          </button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          The original request cannot be restored in this session. Check the order history to
          prevent a duplicate sale.
        </p>
      )}
      <a
        className="inline-block font-medium text-primary underline"
        href="/admin/orders"
        target="_blank"
        rel="noopener noreferrer"
      >
        Check Orders in another tab
      </a>
      <div className="space-y-3 border-t border-border pt-4 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={checked}
            disabled={submitting}
            onChange={(event) => setChecked(event.target.checked)}
          />
          I checked Orders and resolved this sale.
        </label>
        <button
          type="button"
          className="min-h-11 rounded-lg border border-border px-4 font-medium disabled:opacity-50"
          disabled={!checked || submitting || !online}
          onClick={() => {
            forgetIntent(slot);
            setChecked(false);
            setRecovery(null);
          }}
        >
          Clear recovery and start a new order
        </button>
        <p className="text-muted-foreground">Clearing recovery does not cancel a saved order.</p>
      </div>
    </section>
  );
}
