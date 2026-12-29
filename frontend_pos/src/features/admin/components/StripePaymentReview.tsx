import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  listStripeReviews,
  paymentLabel,
  stripeApi,
  type StripeReviewPage,
  type StripeReviewQuery,
  type StripeReviewRow,
} from "../../../api/stripeApi";
import { useDemoRuntime } from "../../../demo/context";
import { useAuthStore } from "../../../stores/authStore";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

type Props = { onSaved: () => Promise<void> };
const initial: StripeReviewQuery = { filter: "unresolved", page: 1, search: "" };
const control =
  "min-h-11 rounded-lg border border-border bg-background px-3 text-sm disabled:opacity-50";

export function StripePaymentReview({ onSaved }: Props) {
  const runtime = useDemoRuntime();
  const admin = useAuthStore((state) => state.user?.role === "ADMIN");
  if (!admin || !runtime.demoMode || !runtime.stripeSandbox) return null;
  return <ReviewPanel onSaved={onSaved} />;
}

function ReviewPanel({ onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initial);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<StripeReviewPage>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const running = useRef(false);

  async function load(next: StripeReviewQuery, row?: StripeReviewRow) {
    if (running.current) return;
    running.current = true;
    setBusy(row?.orderId ?? "list");
    setError("");
    setNotice("");
    setQuery(next);
    try {
      if (row) {
        const view = await stripeApi(row.orderId, true).check(row.attemptId);
        setNotice(
          row.orderNumber +
            " · " +
            paymentLabel(view) +
            (view.refunded ? " · Returned " + formatCurrency(view.refunded / 100) : "") +
            (view.refundFailed ? " · Check failed refund" : ""),
        );
        await onSaved();
      }
      let result = await listStripeReviews(next);
      if (next.page > 1 && !result.rows.length) {
        const first = { ...next, page: 1 };
        setQuery(first);
        result = await listStripeReviews(first);
      }
      setPage(result);
    } catch (e) {
      setPage(undefined);
      setError(getErrorMessage(e, "Unable to verify the list. Refresh before taking payment."));
    } finally {
      setBusy("");
      running.current = false;
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card text-sm">
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left font-medium"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) void load(query);
        }}
      >
        Stripe Sandbox · Payment review
        <span className="text-xs text-primary">{open ? "Hide" : "Review"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-border p-3">
          <p className="text-xs text-muted-foreground">
            All dates · One row per order. Choose <strong>Check Stripe</strong> to update the saved
            payment and refunds without collecting money or issuing a refund.
          </p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void load({ ...query, page: 1, search: search.trim() });
            }}
          >
            <select
              className={control}
              aria-label="Payment filter"
              value={query.filter}
              disabled={!!busy}
              onChange={(e) =>
                void load({
                  filter: e.target.value as StripeReviewQuery["filter"],
                  search: search.trim(),
                  page: 1,
                })
              }
            >
              <option value="unresolved">Open or pending</option>
              <option value="refunds">Refund history</option>
              <option value="all">All checkouts</option>
            </select>
            <input
              className={control + " min-w-0 basis-56 grow"}
              type="search"
              maxLength={255}
              disabled={!!busy}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Exact order number or Stripe reference"
              placeholder="Order number or Stripe ID"
            />
            <button type="submit" className={control} disabled={!!busy}>
              {search.trim() === query.search ? "Refresh list" : "Search"}
            </button>
            {search && (
              <button
                type="button"
                className={control}
                disabled={!!busy}
                onClick={() => {
                  setSearch("");
                  void load({ ...query, page: 1, search: "" });
                }}
              >
                Clear
              </button>
            )}
          </form>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <p role="status" className="text-sm font-medium">
            {busy ? (busy === "list" ? "Loading payments…" : "Checking Stripe…") : notice}
          </p>
          {page && !busy && !page.rows.length && (
            <p>
              {query.filter === "unresolved" && !query.search
                ? "No open checkouts or pending refunds."
                : "No matching orders in this filter."}
            </p>
          )}
          {page && (
            <ul className="divide-y divide-border" aria-busy={!!busy}>
              {page.rows.map((row) => (
                <li key={row.orderId} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 grow">
                    <p className="break-words font-semibold">
                      {row.orderNumber} · Checkout {formatCurrency(row.amount / 100)}
                    </p>
                    <p>
                      {row.staffPaid ? "Paid to staff" : paymentLabel(row)}
                      {row.method && " · " + row.method}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Checkout started {formatDate(row.createdAt)} {formatTime(row.createdAt)}
                    </p>
                    {row.active && (
                      <p className="text-xs font-medium">
                        Do not collect again.{" "}
                        {row.canCheck
                          ? "Check the payment first."
                          : "Open the order to recover checkout."}
                      </p>
                    )}
                    {row.refunded > 0 && <p>Returned {formatCurrency(row.refunded / 100)}</p>}
                    {row.refundFailed && (
                      <p className="text-destructive">Refund failed or cancelled</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {row.canCheck && (
                      <button
                        type="button"
                        className={control}
                        disabled={!!busy}
                        onClick={() => void load(query, row)}
                      >
                        {busy === row.orderId ? "Checking…" : "Check Stripe"}
                      </button>
                    )}
                    <Link
                      className="inline-flex min-h-11 items-center font-semibold text-primary"
                      to={"/admin/order-detail?orderIds=" + encodeURIComponent(row.orderId)}
                    >
                      Open order
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {page && (query.page > 1 || page.hasMore) && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                className={control}
                disabled={!!busy || query.page === 1}
                onClick={() => void load({ ...query, page: query.page - 1 })}
              >
                Previous
              </button>
              <span>Page {query.page}</span>
              <button
                type="button"
                className={control}
                disabled={!!busy || !page.hasMore}
                onClick={() => void load({ ...query, page: query.page + 1 })}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
