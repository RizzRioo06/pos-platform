import { Button } from "./Button";
import { Input, Checkbox } from "./Fields";
import { FormField } from "./FormField";
import { DialogFrame } from "./DialogFrame";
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
    <DialogFrame
      open
      title={title}
      onClose={onCancel}
      busy={loading}
      closeLabel="Close payment dialog"
      description={demoMode ? "Simulated payment. No money will be moved." : undefined}
      footer={
        <Button variant="secondary" className="w-full" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
      }
    >
      {notice && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {onRetry && (
        <Button type="button" onClick={onRetry} variant="outline" className="mt-3 w-full">
          Refresh unpaid orders
        </Button>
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
              <Checkbox
                checked={shouldPrintReceipt}
                onChange={(event) => setShouldPrintReceipt(event.target.checked)}
                disabled={loading}
              />
              <span className="font-medium">Print receipt after payment</span>
            </label>

            <Button
              type="button"
              onClick={() => setSelectedMethod("CASH")}
              disabled={loading}
              variant={selectedMethod === "CASH" ? "primary" : "secondary"}
              aria-pressed={selectedMethod === "CASH"}
            >
              Cash
            </Button>
            {selectedMethod === "CASH" && (
              <div className="rounded-xl border border-border bg-muted/20 p-4">
                <FormField id="received-cash" label="Received amount">
                  <Input
                    inputMode="decimal"
                    value={receivedAmount}
                    disabled={loading}
                    onChange={(event) => setReceivedAmount(event.target.value)}
                  />
                </FormField>
                <div className="mt-2 flex justify-between text-xs">
                  <span className="text-muted-foreground">Change</span>
                  <span className="font-semibold">{formatPaymentAmount(cashChange)}</span>
                </div>
                <Button
                  type="button"
                  onClick={() => onConfirm("CASH", cashReceivedAmount, shouldPrintReceipt)}
                  disabled={loading || !canConfirmCash}
                  className="mt-3 w-full"
                  busy={loading}
                >
                  {demoMode ? "Simulate Cash" : "Confirm Cash"}
                </Button>
              </div>
            )}
            <Button
              type="button"
              onClick={() => onConfirm("PROMPTPAY", undefined, shouldPrintReceipt)}
              disabled={loading}
              className="bg-blue-600 text-white hover:bg-blue-700"
              busy={loading}
            >
              {demoMode ? "Simulate PromptPay" : "QR / PromptPay"}
            </Button>
          </div>
        </>
      )}
    </DialogFrame>
  );
}
