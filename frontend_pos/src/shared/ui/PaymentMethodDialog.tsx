import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useDemoRuntime } from "../../demo/context";

type PaymentMethod = "CASH" | "PROMPTPAY";

interface PaymentMethodDialogProps {
  review: {
    totalAmount: number;
    orders: { id: string; orderNumber?: string | null; grandTotal?: string | number | null }[];
  } | null;
  title: string;
  notice?: string;
  onRetry?: () => void;
  onConfirm: (
    paymentMethod: PaymentMethod,
    receivedAmount?: number,
    shouldPrintReceipt?: boolean,
  ) => void | Promise<void>;
  onCancel: () => void;
  loading?: boolean;
}

const formatPaymentAmount = (amount: number) =>
  amount.toLocaleString("en-US", {
    style: "currency",
    currency: "THB",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

export function PaymentMethodDialog({
  review,
  title,
  notice,
  onRetry,
  onConfirm,
  onCancel,
  loading = false,
}: PaymentMethodDialogProps) {
  const { demoMode } = useDemoRuntime();
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [receivedAmount, setReceivedAmount] = useState("");
  const [shouldPrintReceipt, setShouldPrintReceipt] = useState(true);

  useEffect(() => {
    setSelectedMethod(null);
    setReceivedAmount(review ? Math.ceil(review.totalAmount).toString() : "");
  }, [review]);

  const amount = review?.totalAmount ?? 0;
  const canPay = Boolean(review?.orders.length);
  const cashReceivedAmount = Number(receivedAmount);
  const cashChange = cashReceivedAmount > amount ? cashReceivedAmount - amount : 0;
  const canConfirmCash = Number.isFinite(cashReceivedAmount) && cashReceivedAmount >= amount;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold">{title}</h3>
            {demoMode && (
              <p className="mt-2 text-sm text-amber-700">
                Simulated payment. No money will be moved.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close payment dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {notice && (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            {notice}
          </p>
        )}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 w-full rounded-xl border border-border p-2 text-sm font-medium"
          >
            Refresh unpaid orders
          </button>
        )}
        {canPay && review && (
          <>
            <div className="mt-5 rounded-xl border border-border bg-muted/20 p-4">
              <ul
                aria-label="Unpaid orders"
                className="mb-3 max-h-32 space-y-1 overflow-y-auto text-sm"
              >
                {review.orders.map((order) => (
                  <li key={order.id} className="flex justify-between gap-2">
                    <span>{order.orderNumber || order.id}</span>
                    <span>{formatPaymentAmount(Number(order.grandTotal ?? 0))}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Total</p>
              <p className="mt-1 text-2xl font-semibold">{formatPaymentAmount(amount)}</p>
            </div>

            <div className="mt-5 grid gap-3">
              <label className="flex items-center gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm">
                <input
                  type="checkbox"
                  checked={shouldPrintReceipt}
                  onChange={(event) => setShouldPrintReceipt(event.target.checked)}
                  disabled={loading}
                  className="h-4 w-4 rounded border-border"
                />
                <span className="font-medium">Print receipt after payment</span>
              </label>

              <button
                type="button"
                onClick={() => setSelectedMethod("CASH")}
                disabled={loading}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${
                  selectedMethod === "CASH"
                    ? "bg-primary text-primary-foreground"
                    : "bg-primary/10 text-primary hover:bg-primary/15"
                }`}
              >
                Cash
              </button>
              {selectedMethod === "CASH" && (
                <div className="rounded-xl border border-border bg-muted/20 p-4">
                  <label
                    htmlFor="received-cash"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Received amount
                  </label>
                  <input
                    id="received-cash"
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 text-sm"
                    inputMode="decimal"
                    value={receivedAmount}
                    disabled={loading}
                    onChange={(event) => setReceivedAmount(event.target.value)}
                  />
                  <div className="mt-2 flex justify-between text-xs">
                    <span className="text-muted-foreground">Change</span>
                    <span className="font-semibold">{formatPaymentAmount(cashChange)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onConfirm("CASH", cashReceivedAmount, shouldPrintReceipt)}
                    disabled={loading || !canConfirmCash}
                    className="mt-3 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-70"
                  >
                    {demoMode ? "Simulate Cash" : "Confirm Cash"}
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => onConfirm("PROMPTPAY", undefined, shouldPrintReceipt)}
                disabled={loading}
                className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {demoMode ? "Simulate PromptPay" : "QR / PromptPay"}
              </button>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="mt-4 w-full rounded-xl bg-muted px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted/80"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
