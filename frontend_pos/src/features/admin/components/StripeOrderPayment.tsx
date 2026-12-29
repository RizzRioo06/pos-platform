import { useState } from "react";
import { stripeApi, paymentLabel, type PaymentView } from "../../../api/stripeApi";
import { useAuthStore } from "../../../stores/authStore";
import { validAmount } from "../../../shared/amounts";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

type Props = { id: string; status: string; onSaved: () => Promise<void> };
export function StripeOrderPayment({ id, status, onSaved }: Props) {
  const admin = useAuthStore((state) => state.user?.role === "ADMIN");
  const [view, setView] = useState<PaymentView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [input, setInput] = useState("");
  const [confirm, setConfirm] = useState(false);
  const client = stripeApi(id, true);
  const amount = Math.round(Number(input) * 100);
  const valid = view && validAmount(input, view.refundable / 100) && amount > 0;
  const pending = view?.attempts?.[0]?.refunds.find(
    (row) => !["succeeded", "failed", "canceled"].includes(row.status),
  );
  const run = async (action: "read" | "refresh" | "cancel" | "refund" | "retry") => {
    if (busy) return;
    setBusy(true);
    setError("");
    setConfirm(false);
    try {
      let next: PaymentView;
      if (action === "refund" && view && valid && confirm) {
        next = await client.refund(crypto.randomUUID(), amount, view.refundable);
        setInput("");
      } else if (action === "retry" && pending?.status === "requesting" && view) {
        next = await client.refund(pending.id, pending.amount, view.refundable + pending.amount);
      } else if (action === "refresh" && view?.paidOnline && view.attemptId && view.enabled) {
        next = await client.check(view.attemptId);
      } else if (action !== "read" && view?.active && view.attemptId) {
        next = await client.sync(view.attemptId, action === "cancel");
      } else next = await client.read();
      setView(next);
      if (action !== "read") await onSaved();
    } catch (e) {
      setError(getErrorMessage(e, "Unable to verify payment. Refresh before retrying."));
      try {
        setView(await client.read());
      } catch {
        /* Retain the last confirmed amounts. */
      }
    } finally {
      setBusy(false);
    }
  };
  if (!admin) return <p className="mt-2 text-sm">Stripe Sandbox · {status}</p>;
  return (
    <details
      className="mt-3 space-y-3 rounded-xl border border-border bg-card p-3 text-sm"
      onToggle={(event) => {
        if (event.currentTarget.open) void run("read");
      }}
    >
      <summary className="cursor-pointer font-semibold">
        Stripe Sandbox · {view ? paymentLabel(view) : status.replaceAll("_", " ")}
      </summary>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {view?.refundFailed && (
        <p role="alert" className="text-destructive">
          A refund failed or was cancelled. Check the remaining balance before trying again.
        </p>
      )}
      {view?.attempts?.map((attempt) => (
        <div key={attempt.id} className="space-y-1 break-all border-t border-border pt-2 text-xs">
          <p className="font-semibold">
            {formatCurrency(attempt.amount / 100)} · {attempt.method ?? "Checkout"} ·{" "}
            {attempt.status.replaceAll("_", " ")}
          </p>
          <p>
            {formatDate(attempt.createdAt)} {formatTime(attempt.createdAt)}
          </p>
          {attempt.failureCode && <p>{attempt.failureCode}</p>}
          {attempt.sessionId && <p>Session · {attempt.sessionId}</p>}
          {attempt.intentId && <p>Payment · {attempt.intentId}</p>}
          {attempt.chargeId && <p>Charge · {attempt.chargeId}</p>}
          {attempt.refunds.map((r) => (
            <p key={r.id}>
              Refund · {formatCurrency(r.amount / 100)} · {r.status} · {r.refundId ?? r.id}
            </p>
          ))}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          className="min-h-10 rounded-lg border border-border px-3"
          onClick={() => void run("refresh")}
        >
          {busy ? "Checking…" : "Refresh payment"}
        </button>
        {view?.enabled && pending?.status === "requesting" && (
          <button
            type="button"
            className="min-h-10 rounded-lg border border-border px-3"
            disabled={busy}
            onClick={() => void run("retry")}
          >
            Retry same refund
          </button>
        )}
        {view?.enabled && view.active && view.status !== "PENDING" && (
          <button
            type="button"
            className="min-h-10 rounded-lg border border-border px-3"
            disabled={busy}
            onClick={() => void run("cancel")}
          >
            Expire checkout
          </button>
        )}
      </div>
      {view?.enabled && view.refundable > 0 && !view.refundPending && (
        <div className="space-y-2">
          <label className="block">
            Refund amount · {formatCurrency(view.refundable / 100)} available
            <input
              type="text"
              inputMode="decimal"
              className="mt-2 w-full rounded-lg border border-border bg-background p-3"
              value={input}
              disabled={busy}
              onChange={(e) => {
                setInput(e.target.value);
                setConfirm(false);
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            className="min-h-10 text-primary"
            onClick={() => {
              setInput((view.refundable / 100).toFixed(2));
              setConfirm(false);
            }}
          >
            Use full remaining amount
          </button>
          {valid && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              Return {formatCurrency(amount / 100)} to the original payment method. This does not
              cancel the order.
            </label>
          )}
          <button
            type="button"
            disabled={busy || !valid || !confirm}
            className="min-h-11 w-full rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50"
            onClick={() => void run("refund")}
          >
            Issue sandbox refund
          </button>
        </div>
      )}
    </details>
  );
}
