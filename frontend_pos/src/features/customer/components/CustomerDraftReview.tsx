import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCustomerCart } from "../CustomerCartContext";
import { getCustomerMenuPath } from "../customerSessionOrders";
import type { CustomerDraft, CustomerDraftSnapshot } from "../customerDrafts";

export function CustomerDraftReview() {
  const { store, savedDrafts, orderingReady, draft } = useCustomerCart();
  const navigate = useNavigate();
  const [review, setReview] = useState<{
    key: string;
    source: CustomerDraft;
    destination: CustomerDraftSnapshot;
  } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  if (!savedDrafts.length) return null;
  return (
    <section className="m-4 rounded-xl border border-border p-4 text-sm">
      <p className="font-semibold">Your other saved drafts in this tab</p>
      {savedDrafts.map(([key, saved]) => (
        <div key={key} className="mt-3">
          <p>
            {saved.label || saved.identity.mode} ·{" "}
            {saved.items.reduce((sum, item) => sum + item.quantity, 0)} items
            {saved.pending ? " · submission awaiting resolution" : ""}
          </p>
          <button
            type="button"
            className="mr-3 underline"
            onClick={() => navigate(getCustomerMenuPath(saved.identity))}
          >
            Return to this draft
          </button>
          {draft?.identity.mode === "DINE_IN" && saved.identity.mode === "DINE_IN" && (
            <button
              type="button"
              className="underline"
              disabled={
                !orderingReady || Boolean(saved.pending || draft.pending) || draft.items.length > 0
              }
              onClick={() => {
                setReview({ key, source: saved, destination: store.snapshot() });
                setConfirmed(false);
                setError("");
              }}
            >
              Review transfer to this table
            </button>
          )}
        </div>
      ))}
      {review && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review draft transfer"
          className="mt-4 rounded-xl border border-border bg-card p-4"
        >
          <p className="font-semibold">
            Move this draft from {review.source.label} to {review.destination.table?.name}?
          </p>
          <p className="break-all text-xs">
            From {review.source.identity.tableId} to {review.destination.identity.tableId}
          </p>
          <ul className="my-3">
            {review.source.items.map((item) => (
              <li key={item.cartId}>
                {item.quantity} × {item.name}
                {item.note ? ` · ${item.note}` : ""}
                {item.addOns.map((addOn) => (
                  <span key={addOn.id}> · {addOn.nameEn}</span>
                ))}
                {item.modifierOptions.map((option) => (
                  <span key={option.id}> · {option.nameEn}</span>
                ))}
              </li>
            ))}
          </ul>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />{" "}
            I checked every item and the destination table.
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="mt-3 flex gap-4">
            <button type="button" onClick={() => setReview(null)}>
              Keep drafts separate
            </button>
            <button
              type="button"
              disabled={!confirmed}
              onClick={() => {
                try {
                  if (!store.transfer(review.key, review.source.revision, review.destination))
                    throw Error(
                      "The table or draft changed. Review it again. Pending orders cannot be transferred.",
                    );
                  setReview(null);
                } catch (error) {
                  setError((error as Error).message);
                }
              }}
            >
              Confirm transfer
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
