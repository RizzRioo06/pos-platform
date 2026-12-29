import { returnShare } from "../../../api/paymentApi";
import { validAmount } from "../../../shared/amounts";
import { Input, Checkbox } from "../../../shared/ui/Fields";
import { useEffect, useRef, useState } from "react";
import {
  closeStalledReceipt,
  getReceiptHistory,
  requestReceipt,
  type ReceiptDocument,
  type ReceiptHistory,
} from "../../../api/printJobApi";
import { DialogFrame } from "../../../shared/ui/DialogFrame";
import { Button } from "../../../shared/ui/Button";
import { formatCurrency, formatDate, formatTime } from "../../../utils/format";
import { getPrinterSettings } from "../../../utils/printerSettings";
import { getErrorMessage } from "../../../utils/errors";

const receiptBaht = (satang: number) => satang / 100;

const title = {
  payment: "Payment receipt",
  manual: "Share refund",
  share: "Payment share",
  stripe: "Stripe Sandbox refund",
  retail: "Retail refund",
};
const timestamp = (value: string) => formatDate(value) + " " + formatTime(value);

export function ReceiptDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [returning, setReturning] = useState<ReceiptDocument>();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [verified, setVerified] = useState(false);
  const [data, setData] = useState<ReceiptHistory>();
  const [selection, setSelection] = useState<ReceiptDocument>();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const locked = useRef(false);
  const { paperSize, receiptLanguage } = getPrinterSettings();

  useEffect(() => {
    let active = true;
    getReceiptHistory(orderId)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) setError(getErrorMessage(e, "Unable to read receipt history."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  const refundReady =
    returning?.refundable &&
    validAmount(amount, receiptBaht(returning.refundable)) &&
    Number(amount) > 0 &&
    reason.trim() &&
    verified;
  async function refund() {
    if (locked.current || !returning?.refundable || !refundReady) return;
    locked.current = true;
    setSending(true);
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await returnShare(orderId, {
        action: "REFUND",
        tenderId: returning.id,
        amount: Number(amount),
        expectedRemaining: receiptBaht(returning.refundable),
        reason,
        returned: true,
      });
      setNotice("Refund recorded. Check the updated receipt history.");
      try {
        setData(await getReceiptHistory(orderId));
      } catch {
        setData(undefined);
        setError("History could not be loaded. Refresh history before making another refund.");
      }
    } catch (error) {
      setData(undefined);
      setError(
        getErrorMessage(error, "Refund status uncertain.") +
          " Refresh history and verify the return before taking any further action.",
      );
    } finally {
      setReturning(undefined);
      locked.current = false;
      setLoading(false);
      setSending(false);
    }
  }
  async function refresh(doc?: ReceiptDocument) {
    setReturning(undefined);
    if (locked.current) return;
    locked.current = true;
    setSending(Boolean(doc));
    setLoading(true);
    setSelection(undefined);
    setError("");
    setNotice("");
    let actionConfirmed = false;
    try {
      if (doc?.canClose && doc.activeJobId) {
        await closeStalledReceipt(orderId, doc.activeJobId);
        setNotice("Stalled job closed. No copy was sent.");
      } else if (doc) {
        const job = await requestReceipt(orderId, {
          documentId: doc.id,
          previousJobId: doc.history[0]?.id ?? null,
          paperSize,
          receiptLanguage,
          confirmed: true,
        });
        setNotice(
          "Receipt request · " +
            job.status.toLowerCase() +
            ". Check history for the latest printer status.",
        );
      }
      actionConfirmed = !!doc;
      setData(await getReceiptHistory(orderId));
    } catch (e) {
      setData(undefined);
      if (actionConfirmed) {
        setError(
          "History could not be loaded. Check the printer and refresh history before requesting another copy.",
        );
        return;
      }
      // The server may have queued the job even when this device timed out.
      setError(
        doc?.canClose
          ? "Unable to confirm closure. Refresh history before proceeding."
          : doc
            ? "Print status uncertain. Check the printer and refresh history before requesting another copy."
            : getErrorMessage(e, "Unable to read receipt history."),
      );
    } finally {
      locked.current = false;
      setSending(false);
      setLoading(false);
    }
  }

  return (
    <DialogFrame
      open
      title="Receipts"
      onClose={onClose}
      busy={sending}
      description="Printing never takes payment or issues a refund."
      footer={
        <>
          <Button variant="outline" disabled={loading} onClick={() => void refresh()}>
            Refresh history
          </Button>
          <Button disabled={sending} onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <p role="status">
          {loading ? (sending ? "Updating receipt…" : "Checking receipt history…") : notice}
        </p>
        {data?.documents.map((doc) => {
          const last = doc.history[0];
          const isSelected = selection?.id === doc.id;
          const failed = last?.status === "FAILED";
          const action = last
            ? failed
              ? "Retry print"
              : "Print copy"
            : doc.kind === "payment" || doc.kind === "share"
              ? "Print receipt"
              : "Print refund receipt";
          return (
            <section key={doc.id} className="space-y-2 rounded-xl border border-border p-3">
              <div className="flex flex-wrap justify-between gap-2 font-semibold">
                <h3>{title[doc.kind]}</h3>
                <span>{formatCurrency(receiptBaht(doc.amount))}</span>
              </div>
              <p className="break-words text-xs text-muted-foreground">
                {doc.orderNumber} · {doc.method ?? data.method} · {timestamp(doc.recordedAt)}
              </p>
              {doc.kind !== "payment" && (
                <p className="break-all text-xs">
                  {doc.kind === "share" ? "Share" : "Refund"} reference · {doc.id}
                </p>
              )}
              {doc.kind === "share" && doc.received != null && doc.received > doc.amount && (
                <p>
                  Received {formatCurrency(receiptBaht(doc.received))} · Change{" "}
                  {formatCurrency(receiptBaht(doc.received - doc.amount))}
                </p>
              )}
              {!!doc.refundable &&
                (returning?.id === doc.id ? (
                  <fieldset disabled={loading} className="grid gap-3 rounded-lg bg-muted/30 p-3">
                    <p>
                      Return up to {formatCurrency(receiptBaht(doc.refundable))} by {doc.method}.
                      This records a manual refund.
                      {doc.method === "CASH"
                        ? " An open drawer will be adjusted automatically."
                        : ""}
                    </p>
                    <label>
                      Refund amount
                      <Input
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setVerified(false);
                        }}
                      />
                    </label>
                    <label>
                      Reason
                      <Input
                        maxLength={120}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={verified}
                        onChange={(e) => setVerified(e.target.checked)}
                      />
                      I returned this amount to the customer
                    </label>
                    <Button
                      variant="destructive"
                      disabled={!refundReady || loading}
                      onClick={() => void refund()}
                    >
                      Record refund
                    </Button>
                    <Button variant="outline" onClick={() => setReturning(undefined)}>
                      Cancel
                    </Button>
                  </fieldset>
                ) : (
                  <Button
                    variant="outline"
                    disabled={loading}
                    onClick={() => {
                      setSelection(undefined);
                      setAmount("");
                      setReason("");
                      setVerified(false);
                      setReturning(doc);
                    }}
                  >
                    Refund this share
                  </Button>
                ))}
              {last ? (
                <details>
                  <summary className="cursor-pointer py-2 font-medium">
                    {last.status} · {doc.history.length}{" "}
                    {doc.history.length === 1 ? "request" : "requests"}
                  </summary>
                  <ol className="divide-y divide-border">
                    {doc.history.map((job) => (
                      <li key={job.id} className="break-words py-2 text-xs">
                        <p>
                          {job.isReprint ? "Copy" : "Original"} · {job.status} ·{" "}
                          {timestamp(job.createdAt)}
                        </p>
                        <p>
                          {job.printerId} · Attempts {job.attemptCount}
                          {job.completedAt && " · Completed " + timestamp(job.completedAt)}
                        </p>
                        {job.requesterId && <p>Staff ID · {job.requesterId}</p>}
                        {job.closedBy && <p>Closed by · {job.closedBy}</p>}
                        {job.errorCode && <p className="text-destructive">{job.errorCode}</p>}
                      </li>
                    ))}
                  </ol>
                </details>
              ) : (
                <p className="text-muted-foreground">No print requests yet.</p>
              )}
              {doc.reversed ? (
                <p role="alert" className="text-destructive">
                  Refund reversed. Do not use earlier copies.
                </p>
              ) : doc.canClose && doc.activeJobId ? (
                <div className="space-y-2">
                  <p role="alert">
                    The Android worker stopped reporting progress. Paper may already have printed.
                  </p>
                  {isSelected ? (
                    <>
                      <p>
                        Stop the worker and check the paper tray. Closing this job records uncertain
                        delivery and sends no copy.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => setSelection(undefined)}>
                          Cancel
                        </Button>
                        <Button
                          variant="destructive"
                          disabled={loading}
                          onClick={() => void refresh(doc)}
                        >
                          Printer checked · Close job
                        </Button>
                      </div>
                    </>
                  ) : (
                    <Button disabled={loading} variant="outline" onClick={() => setSelection(doc)}>
                      Review stalled job
                    </Button>
                  )}
                </div>
              ) : doc.activeJobId ? (
                <p className="text-muted-foreground">
                  Waiting for the printer. Check the Android worker and connection, then refresh
                  history. Do not request another copy.
                </p>
              ) : isSelected ? (
                <div className="space-y-3 rounded-lg bg-muted p-3">
                  <p>
                    {last
                      ? "Check the paper tray first. This will send one copy marked COPY."
                      : "Send one receipt to the configured printer?"}{" "}
                    · {paperSize}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => setSelection(undefined)}>
                      Cancel
                    </Button>
                    <Button disabled={loading} onClick={() => void refresh(doc)}>
                      Confirm print
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {failed && (
                    <p role="alert" className="text-destructive">
                      Check for a partial print, then check power, paper and connection before
                      retrying.
                    </p>
                  )}
                  <Button variant="outline" disabled={loading} onClick={() => setSelection(doc)}>
                    {action}
                  </Button>
                </>
              )}
            </section>
          );
        })}
      </div>
    </DialogFrame>
  );
}
