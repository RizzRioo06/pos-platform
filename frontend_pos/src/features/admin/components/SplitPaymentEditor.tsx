import { useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  collectShare,
  returnShare,
  type OrderGroupPaymentReview,
  type OrderGroupPaymentResult,
  type ShareSelection,
} from "../../../api/paymentApi";
import { useDemoRuntime } from "../../../demo/context";
import { validAmount, reviewCash } from "../../../shared/amounts";
import { Button } from "../../../shared/ui/Button";
import { Checkbox, Input, Select } from "../../../shared/ui/Fields";
import { formatCurrency, formatTime } from "../../../utils/format";
import { getErrorMessage, isUncertainWrite } from "../../../utils/errors";
import { ReceiptDialog } from "./ReceiptDialog";

interface Props {
  review: OrderGroupPaymentReview;
  version: string;
  admin: boolean;
  onReview: (next: OrderGroupPaymentReview) => void;
  onPaid: (result: OrderGroupPaymentResult, print: boolean) => Promise<void>;
  onBack: () => void;
  onBusy: (busy: boolean) => void;
  onRefresh: (uncertain?: boolean) => void;
}

const cents = (value: number) => Math.round(value * 100);
export function SplitPaymentEditor({
  review,
  version,
  admin,
  onReview,
  onPaid,
  onBack,
  onRefresh,
  onBusy,
}: Props) {
  const { demoMode } = useDemoRuntime();
  const rows = review.split?.tenders ?? [];
  const last = rows.at(-1);
  const [mode, setMode] = useState<ShareSelection["mode"]>(last?.mode ?? "CUSTOM");
  const [people, setPeople] = useState(String(last?.people ?? 2));
  const [chosen, setChosen] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<"CASH" | "PROMPTPAY">();
  const [received, setReceived] = useState("");
  const [verified, setVerified] = useState(false);
  const [print, setPrint] = useState(review.checkoutRules?.printReceiptByDefault ?? true);
  const [busy, setBusy] = useState(false);
  const [receipts, setReceipts] = useState(false);
  const [undo, setUndo] = useState(false);
  const [reason, setReason] = useState("");
  const lock = useRef(false);
  const id = review.orders[0]!.id;
  const remaining = review.split?.remaining ?? review.totalAmount;
  const used = new Set(rows.flatMap((r) => r.itemIds));
  const lines = review.orders.flatMap((order) =>
    (order.items ?? [])
      .filter(
        (item) =>
          item.id &&
          item.status !== "CANCELLED" &&
          !used.has(item.id) &&
          Number(item.lineTotal) > 0,
      )
      .map((item) => ({
        id: item.id!,
        label: [
          order.orderNumber,
          item.quantity +
            " × " +
            (item.soldNameEn || item.manualName || item.menuItem?.nameEn || item.name || "Item"),
        ]
          .filter(Boolean)
          .join(" · "),
        price: Number(item.lineTotal),
      })),
  );
  const count = Number(people) - rows.length;
  const equal =
    Number.isInteger(count) &&
    count >= 1 &&
    Number(people) >= 2 &&
    Number(people) <= 100 &&
    cents(remaining) >= count
      ? Math.ceil(cents(remaining) / count) / 100
      : 0;
  const itemAmount =
    chosen.length && chosen.length === lines.length
      ? remaining
      : lines.reduce((n, i) => n + (chosen.includes(i.id) ? cents(i.price) : 0), 0) / 100;
  const amount =
    mode === "CUSTOM"
      ? validAmount(custom)
        ? Number(custom)
        : 0
      : mode === "EQUAL"
        ? equal
        : itemAmount;
  const final = cents(amount) === cents(remaining);
  const valid = amount > 0 && amount <= remaining && (!final || !!last);
  const cash = reviewCash(received, amount);
  const ready = valid && (method === "CASH" ? cash.valid : method === "PROMPTPAY" && verified);
  const share: ShareSelection =
    mode === "EQUAL"
      ? { mode, people: Number(people) }
      : mode === "ITEMS"
        ? { mode, itemIds: chosen }
        : { mode };
  function resetTender() {
    setMethod(undefined);
    setReceived("");
    setVerified(false);
  }
  async function submit() {
    if (lock.current) return;
    if (undo ? !last || !reason.trim() || !verified : !ready) return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    try {
      if (undo && last) {
        const result = await returnShare(id, {
          action: "VOID",
          tenderId: last.id,
          amount: last.amount,
          expectedRemaining: last.amount,
          reason,
          returned: true,
        });
        if (result.review) onReview(result.review);
        else onRefresh();
        return;
      }
      const result = await collectShare(id, {
        version,
        previousId: last?.id ?? null,
        share,
        amount,
        tender:
          method === "CASH"
            ? { method, received: Number(received) }
            : { method: "PROMPTPAY", verified: true },
      });
      if ("payment" in result) await onPaid(result.payment, print);
      else onReview(result.review);
    } catch (error) {
      const uncertain = isUncertainWrite(error);
      if (!uncertain)
        toast.error(getErrorMessage(error, "Check the recorded shares before continuing."));
      onRefresh(uncertain);
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <section aria-label="Split payment" className="mt-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Split payment</h3>
        {!last && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={onBack}>
            Back to payment
          </Button>
        )}
      </div>
      {last && (
        <div className="space-y-2 rounded-xl border border-border p-3">
          <ol className="max-h-32 overflow-y-auto">
            {rows.map((row, i) => (
              <li className="flex justify-between gap-2 py-1" key={row.id}>
                <span>
                  {i + 1}. {row.method === "CASH" ? "Cash" : "PromptPay"} ·{" "}
                  {formatTime(row.createdAt)}
                </span>
                <span className="text-right">
                  {formatCurrency(row.amount)}
                  {row.received > row.amount && (
                    <span className="block text-xs text-muted-foreground">
                      Change {formatCurrency((cents(row.received) - cents(row.amount)) / 100)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <p className="flex justify-between">
            <span>Collected</span>
            <span>{formatCurrency(review.split!.paid)}</span>
          </p>
          <p role="status" className="flex justify-between text-base font-semibold text-primary">
            <span>Remaining</span>
            <span>{formatCurrency(remaining)}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setReceipts(true)}>
              Share receipts
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onRefresh()}>
              Refresh balance
            </Button>
            {admin && !undo && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  resetTender();
                  setUndo(true);
                }}
              >
                Return last share
              </Button>
            )}
          </div>
          {receipts && <ReceiptDialog orderId={id} onClose={() => setReceipts(false)} />}
        </div>
      )}
      {undo && last ? (
        <fieldset disabled={busy} className="grid gap-3">
          <p>
            Return {formatCurrency(last.amount)} through{" "}
            {last.method === "CASH" ? "cash" : "PromptPay"} before recording this correction. This
            action reopens the balance.
            {last.method === "CASH" && " An open drawer will be adjusted automatically."}
          </p>
          <label>
            Reason
            <Input maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <label className="flex items-center gap-2">
            <Checkbox checked={verified} onChange={(e) => setVerified(e.target.checked)} />I
            returned the full share
          </label>
          <Button
            disabled={!reason.trim() || !verified || busy}
            variant="destructive"
            onClick={() => void submit()}
          >
            Record return
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setUndo(false);
              resetTender();
            }}
          >
            Back
          </Button>
        </fieldset>
      ) : (
        <fieldset disabled={busy} className="grid min-w-0 gap-3">
          {!last && (
            <label>
              Split by
              <Select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value as ShareSelection["mode"]);
                  resetTender();
                }}
              >
                <option value="CUSTOM">Custom amount</option>
                <option value="EQUAL">Equal shares</option>
                <option value="ITEMS">Items</option>
              </Select>
            </label>
          )}
          {mode === "CUSTOM" && (
            <div className="flex items-end gap-2">
              <label className="min-w-0 flex-1">
                Share amount
                <Input
                  inputMode="decimal"
                  value={custom}
                  onChange={(e) => {
                    setCustom(e.target.value);
                    resetTender();
                  }}
                />
              </label>
              {last && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setCustom(String(remaining));
                    resetTender();
                  }}
                >
                  Remaining
                </Button>
              )}
            </div>
          )}
          {mode === "EQUAL" &&
            (last ? (
              <p>
                Person {rows.length + 1} of {people}
              </p>
            ) : (
              <label>
                Number of people (2–100)
                <Input
                  inputMode="numeric"
                  value={people}
                  onChange={(e) => {
                    setPeople(e.target.value);
                    resetTender();
                  }}
                />
              </label>
            ))}
          {mode === "ITEMS" && (
            <div>
              <p className="text-xs text-muted-foreground">
                Choose whole lines. The last share includes any delivery fee.
              </p>
              <div className="max-h-44 divide-y divide-border overflow-y-auto">
                {lines.map((line) => (
                  <label key={line.id} className="flex items-center gap-2 py-3">
                    <Checkbox
                      checked={chosen.includes(line.id)}
                      onChange={(e) => {
                        setChosen(
                          e.target.checked
                            ? [...chosen, line.id]
                            : chosen.filter((i) => i !== line.id),
                        );
                        resetTender();
                      }}
                    />
                    <span className="min-w-0 flex-1 break-words">{line.label}</span>
                    <span>{formatCurrency(line.price)}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {!valid && (
            <p className="text-xs text-muted-foreground">
              {last
                ? "Choose a share within the remaining balance."
                : "The first share must be less than the total. Once collected, prices and orders are locked."}
            </p>
          )}
          {valid && (
            <>
              <p className="flex justify-between font-semibold">
                <span>{final ? "Final share" : "This share"}</span>
                <span>{formatCurrency(amount)}</span>
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant={method === "CASH" ? "primary" : "secondary"}
                  disabled={review.checkoutRules?.acceptCash === false}
                  aria-pressed={method === "CASH"}
                  onClick={() => {
                    resetTender();
                    setMethod("CASH");
                    setReceived(String(amount));
                  }}
                >
                  Cash
                </Button>
                <Button
                  variant={method === "PROMPTPAY" ? "primary" : "secondary"}
                  disabled={review.checkoutRules?.acceptPromptPay === false}
                  aria-pressed={method === "PROMPTPAY"}
                  onClick={() => {
                    resetTender();
                    setMethod("PROMPTPAY");
                  }}
                >
                  PromptPay
                </Button>
              </div>
              {method === "CASH" && (
                <>
                  <label>
                    Cash received
                    <Input
                      inputMode="decimal"
                      value={received}
                      onChange={(e) => setReceived(e.target.value)}
                    />
                  </label>
                  <p>
                    {cash.valid
                      ? "Change · " + formatCurrency(cash.change)
                      : "Enter enough cash for this share."}
                  </p>
                </>
              )}
              {method === "PROMPTPAY" && (
                <label className="flex items-center gap-2">
                  <Checkbox checked={verified} onChange={(e) => setVerified(e.target.checked)} />
                  {demoMode
                    ? "Simulate verified transfer"
                    : "I verified this transfer in the shop account"}
                </label>
              )}
              {final && (
                <label className="flex items-center gap-2">
                  <Checkbox checked={print} onChange={(e) => setPrint(e.target.checked)} />
                  Print combined receipt
                </label>
              )}
              {method && (
                <Button busy={busy} disabled={!ready || busy} onClick={() => void submit()}>
                  {demoMode ? "Simulate" : "Record"} {formatCurrency(amount)} ·{" "}
                  {final ? "Settle bill" : "Collect share"}
                </Button>
              )}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
