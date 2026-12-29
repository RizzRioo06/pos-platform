import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  applyDiscount,
  disablePromotion,
  listPromotions,
  paymentReviewIsStale,
  previewDiscount,
  savePromotion,
  type DiscountPreview,
  type DiscountRequest,
  type DiscountRule,
  type OrderGroupPaymentReview,
  type Promotions,
} from "../../../api/paymentApi";
import { Button } from "../../../shared/ui/Button";
import { Input, Select } from "../../../shared/ui/Fields";
import { getErrorMessage } from "../../../utils/errors";
import { formatCurrency } from "../../../utils/format";

interface Props {
  review: OrderGroupPaymentReview;
  version: string;
  onBusy: (busy: boolean) => void;
  onSaved: (review: OrderGroupPaymentReview) => void;
  onBack: () => void;
  onRefresh: () => void;
}

function ruleLabel(rule: DiscountRule) {
  if (rule.kind === "PERCENT") return rule.value + "% off";
  const price = formatCurrency(rule.value);
  return rule.kind === "UNIT_PRICE" ? price + " per unit" : price + " off";
}

export function DiscountEditor({ review, version, onBusy, onSaved, onBack, onRefresh }: Props) {
  const [catalog, setCatalog] = useState<Promotions>();
  const [scope, setScope] = useState("");
  const [choice, setChoice] = useState("CUSTOM");
  const [kind, setKind] = useState<DiscountRule["kind"]>("PERCENT");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [startsOn, setStart] = useState("");
  const [endsOn, setEnd] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ request: DiscountRequest; result: DiscountPreview }>();
  const id = review.orders[0]!.id;
  useEffect(() => {
    let closed = false;
    listPromotions()
      .then((data) => {
        if (closed) return;
        setCatalog(data);
        setStart(data.today);
        setEnd(data.today);
      })
      .catch(() => {
        if (!closed) setError("Saved offers unavailable. You can still enter a custom discount.");
      });
    return () => {
      closed = true;
    };
  }, []);
  const selectedLine = review.orders
    .flatMap((o) => o.items ?? [])
    .find((item) => item.id === scope);
  const offer = catalog?.offers.find((o) => o.id === choice);
  const rule = { kind, value: Number(value) };
  const validRule =
    /^\d+(\.\d{1,2})?$/.test(value) && rule.value > 0 && (kind !== "PERCENT" || rule.value < 100);
  const canPreview = offer
    ? offer.startsOn <= catalog!.today && (offer.kind !== "UNIT_PRICE" || !!scope)
    : !!reason.trim() && (choice === "CLEAR" || (validRule && (kind !== "UNIT_PRICE" || !!scope)));
  const request: DiscountRequest = {
    version,
    itemId: scope || null,
    adjustment: offer
      ? { kind: "PROMOTION", promotionId: offer.id }
      : choice === "CLEAR"
        ? { kind: "CLEAR", reason }
        : { kind: "CUSTOM", reason, rule },
  };
  async function run(task: () => Promise<void>, saving = false) {
    if (busy) return;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      await task();
    } catch (err) {
      const message = getErrorMessage(err, "Could not verify the discount. Check the bill again.");
      if (saving || paymentReviewIsStale(err)) {
        toast.error(message);
        onRefresh();
      } else setError(message);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <section aria-label="Discounts and promotions" className="mt-4 text-sm">
      {preview ? (
        <div className="space-y-3">
          <p className="font-semibold">Review adjustment</p>
          <p>
            {selectedLine
              ? selectedLine.quantity +
                " × " +
                (selectedLine.soldNameEn ||
                  selectedLine.manualName ||
                  selectedLine.menuItem?.nameEn ||
                  selectedLine.name ||
                  "Item")
              : "Entire unpaid bill"}
          </p>
          <p className="break-words">
            {offer?.name ?? reason} ·{" "}
            {choice === "CLEAR" ? "Remove discount" : ruleLabel(offer ?? rule)}
          </p>
          <div role="status" className="rounded-xl bg-muted/40 p-3">
            <p>Current total {formatCurrency(preview.result.before)}</p>
            <p>Discount after change {formatCurrency(preview.result.discount)}</p>
            <p className="mt-1 text-lg font-semibold">
              New total {formatCurrency(preview.result.after)}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setPreview(undefined)}>
              Edit
            </Button>
            <Button
              busy={busy}
              disabled={busy}
              onClick={() =>
                void run(async () => onSaved(await applyDiscount(id, preview.request)), true)
              }
            >
              Apply change
            </Button>
          </div>
        </div>
      ) : (
        <fieldset disabled={busy} className="grid min-w-0 gap-3">
          <label>
            Apply to
            <Select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">Entire unpaid bill</option>
              {review.orders.flatMap((o) =>
                (o.items ?? [])
                  .filter((i) => i.id && i.status !== "CANCELLED")
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {o.orderNumber} · {i.quantity} ×{" "}
                      {i.soldNameEn || i.manualName || i.menuItem?.nameEn || i.name || "Item"} ·{" "}
                      {formatCurrency(Number(i.lineTotal))}
                      {Number(i.discountAmount) > 0
                        ? " (was " +
                          formatCurrency(Number(i.lineTotal) + Number(i.discountAmount)) +
                          ")"
                        : ""}
                    </option>
                  )),
              )}
            </Select>
          </label>
          <label>
            Adjustment
            <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="CUSTOM">Custom discount</option>
              <option value="CLEAR">Remove discount</option>
              {catalog?.offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {ruleLabel(o)}
                  {o.startsOn > catalog.today ? " · Scheduled" : ""}
                </option>
              ))}
            </Select>
          </label>
          {choice === "CUSTOM" && (
            <div className="grid grid-cols-2 gap-2">
              <label>
                Type
                <Select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as DiscountRule["kind"])}
                >
                  <option value="PERCENT">Percent off</option>
                  <option value="FIXED">Amount off</option>
                  <option value="UNIT_PRICE">New unit price</option>
                </Select>
              </label>
              <label>
                {kind === "PERCENT" ? "Percentage" : "Amount"}
                <Input
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              </label>
            </div>
          )}
          {offer ? (
            <div>
              <p>
                Valid {offer.startsOn} through {offer.endsOn}
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  if (window.confirm("Disable this promotion for future adjustments?"))
                    void run(async () => {
                      setCatalog(await disablePromotion(offer.id));
                      setChoice("CUSTOM");
                    });
                }}
              >
                Disable offer
              </Button>
            </div>
          ) : (
            <label>
              {choice === "CLEAR" ? "Reason for removal" : "Reason or offer name"}
              <Input maxLength={80} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          )}
          {(offer?.kind ?? kind) === "UNIT_PRICE" && !scope && choice !== "CLEAR" && (
            <p>Choose an item to set its unit price.</p>
          )}
          <p className="text-xs text-muted-foreground">
            Replaces discounts on the selected items. Extras, packaging and delivery stay unchanged.
            Use a reason without personal details.
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onBack}>
              Back to payment
            </Button>
            <Button
              disabled={!canPreview || busy}
              onClick={() =>
                void run(async () =>
                  setPreview({ request, result: await previewDiscount(id, request) }),
                )
              }
            >
              Preview
            </Button>
          </div>
          {catalog && choice === "CUSTOM" && (
            <details className="min-w-0 border-t border-border pt-3">
              <summary className="cursor-pointer font-medium">Save as a reusable offer</summary>
              <p className="my-2 text-xs">
                Uses the name and pricing rule above. Staff with admin access select this offer at
                checkout.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label>
                  Starts
                  <Input type="date" value={startsOn} onChange={(e) => setStart(e.target.value)} />
                </label>
                <label>
                  Ends
                  <Input
                    type="date"
                    min={startsOn}
                    value={endsOn}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
              </div>
              <Button
                className="mt-2 w-full"
                variant="secondary"
                disabled={
                  !validRule ||
                  !reason.trim() ||
                  !startsOn ||
                  endsOn < startsOn ||
                  endsOn < catalog.today ||
                  busy
                }
                onClick={() =>
                  void run(async () => {
                    const data = await savePromotion({ name: reason, rule, startsOn, endsOn });
                    setCatalog(data);
                    const saved = data.offers.find(
                      (o) =>
                        !catalog.offers.some((old) => o.id === old.id) &&
                        o.name === reason.trim() &&
                        o.kind === kind &&
                        o.value === rule.value &&
                        o.startsOn === startsOn &&
                        o.endsOn === endsOn,
                    );
                    if (saved) setChoice(saved.id);
                    toast.success("Offer saved. The bill is unchanged.");
                  })
                }
              >
                Save offer
              </Button>
            </details>
          )}
        </fieldset>
      )}
    </section>
  );
}
