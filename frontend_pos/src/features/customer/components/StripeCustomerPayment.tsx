import { useEffect, useMemo, useRef, useState } from "react";
import { checkoutKey, paymentLabel, stripeApi, type PaymentView } from "../../../api/stripeApi";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

export function StripeCustomerPayment({
  id,
  confirmation = false,
}: {
  id: string;
  confirmation?: boolean;
}) {
  if (!checkoutKey(id)) return null;
  return <PaymentPanel key={id} id={id} confirmation={confirmation} />;
}

function PaymentPanel({ id, confirmation }: { id: string; confirmation: boolean }) {
  const client = useMemo(() => stripeApi(id), [id]);
  const [view, setView] = useState<PaymentView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const revision = useRef(0);
  const [unverified, setUnverified] = useState(false);

  useEffect(() => {
    let disposed = false;
    const query = new URLSearchParams(window.location.search);
    const returned = confirmation ? query.get("checkout") : null;
    const attemptId = query.get("attempt");
    const current = ++revision.current;
    const read = async () => {
      try {
        // The browser return is a hint to verify, never permission to pay or cancel.
        const data =
          returned && attemptId ? await client.sync(attemptId, false) : await client.read();
        if (!disposed && current === revision.current) setView(data);
      } catch {
        if (!disposed && current === revision.current) {
          setUnverified(true);
          setError("Payment status unavailable. Check again before paying staff.");
        }
      }
    };
    void read();
    return () => {
      disposed = true;
    };
  }, [client, confirmation]);

  useEffect(() => {
    if (busy || !view || unverified) return;
    let disposed = false;
    let reading = false;
    const refresh = async () => {
      if (document.visibilityState === "hidden" || reading || inFlight.current) return;
      reading = true;
      const current = revision.current;
      try {
        const data = await client.read();
        if (!disposed && current === revision.current) {
          setView(data);
          setError("");
        }
      } catch {
        if (!disposed && current === revision.current) {
          setUnverified(true);
          setError("Waiting for the payment service. Check again before paying staff.");
        }
      } finally {
        reading = false;
      }
    };
    const timer = view.active || view.refundPending ? window.setInterval(refresh, 6000) : undefined;
    // Returning with the browser Back button can restore an unpaid page from memory.
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [busy, client, view, unverified]);

  const run = async (action: "refresh" | "cancel" | "pay") => {
    if (inFlight.current || (unverified && action !== "refresh")) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    revision.current++;
    try {
      if (action === "pay" && view) {
        const { url } = await client.start(view.amount);
        if (url) {
          if (new URL(url).origin !== "https://checkout.stripe.com") throw Error();
          window.location.assign(url);
          return;
        }
      }
      const latest = action === "cancel" && view ? view : await client.read();
      setView(
        latest.active && latest.attemptId
          ? await client.sync(latest.attemptId, action === "cancel")
          : latest,
      );
      setUnverified(false);
    } catch (e) {
      setError(getErrorMessage(e, "Check payment status before retrying."));
      // A timeout can mean the payment actually succeeded. Require a fresh check.
      setUnverified(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const staffPaid = view?.status === "PAID" && view.paidOnline === false;
  const method =
    view?.method === "CARD"
      ? "Card"
      : view?.method === "PROMPTPAY"
        ? "PromptPay"
        : view?.method === "CASH"
          ? "Cash"
          : null;
  const returnedFromCancel =
    confirmation && new URLSearchParams(window.location.search).get("checkout") === "cancel";
  const retry = view && ["FAILED", "EXPIRED", "CANCELLED"].includes(view.status);
  return (
    <section className="mt-4 w-full rounded-xl border border-border bg-card p-4 text-left text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{staffPaid ? "Paid to staff" : "Stripe Sandbox"}</span>
        <span role="status" className="font-medium text-primary">
          {busy
            ? "Checking payment…"
            : unverified
              ? "Status unverified"
              : view
                ? paymentLabel(view)
                : "Checking status…"}
        </span>
      </div>
      {view?.split && !unverified && !view.paidOnline && !staffPaid && (
        <p className="mt-2">
          {view.eligible
            ? "Remaining balance · " + formatCurrency(view.amount / 100)
            : "Split in progress. Please confirm the balance with staff."}
        </p>
      )}
      {view && !view.split && !unverified && Number(view.discount) > 0 && (
        <p className="mt-2">Total after discount · {formatCurrency(view.amount / 100)}</p>
      )}
      {view && !unverified && method && (
        <p className="mt-2">
          {method} · {formatCurrency(view.amount / 100)}
        </p>
      )}
      {view &&
        !view.split &&
        !unverified &&
        view.eligible === false &&
        view.status === "UNPAID" && <p className="mt-2">Please pay staff for this order.</p>}
      {view?.refundFailed && !unverified && (
        <p role="alert" className="mt-2 text-destructive">
          A refund did not go through. Please contact staff.
        </p>
      )}
      {view?.refunded && !unverified ? (
        <p className="mt-2">Returned {formatCurrency(view.refunded / 100)}</p>
      ) : null}
      {view?.payable && !unverified && (
        <p className="mt-2 text-muted-foreground">
          {view.active
            ? returnedFromCancel
              ? "You left Checkout. Cancel it below to release this bill or resume payment."
              : "Finish or cancel Checkout before paying staff."
            : "Pay this order only or pay staff later. Test payments only."}
        </p>
      )}
      {view?.status === "PENDING" && (
        <p className="mt-2">Waiting for Stripe. Please do not pay again.</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {view?.payable && !unverified && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run("pay")}
            className="min-h-11 grow rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60"
          >
            {retry ? "Retry payment" : view.active ? "Resume checkout" : "Pay online"} ·{" "}
            {formatCurrency(view.amount / 100)}
          </button>
        )}
        {view?.active && !unverified && view.status !== "PENDING" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run("cancel")}
            className="min-h-11 rounded-xl border border-border px-3"
          >
            Cancel checkout
          </button>
        )}
        {(error || view) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run("refresh")}
            className="min-h-11 px-3 font-medium text-primary"
          >
            Check status
          </button>
        )}
      </div>
    </section>
  );
}
