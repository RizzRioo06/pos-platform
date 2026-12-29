import type { StaffCheckoutRules } from "../../api/paymentApi";
import { reviewCash, tenderSuggestions } from "../amounts";
import { formatPaymentAmount } from "../../utils/format";
import { Button } from "./Button";
import { Input, Checkbox } from "./Fields";
import { FormField } from "./FormField";
import { DialogFrame } from "./DialogFrame";
import { useEffect, useState, type ReactNode } from "react";
import { useDemoRuntime } from "../../demo/context";

type PaymentMethod = "CASH" | "PROMPTPAY";

interface PaymentMethodDialogProps {
  editor?: ReactNode;
  onSplit?: () => void;
  onEditDiscount?: () => void;
  review: {
    checkoutRules?: StaffCheckoutRules;
    split?: { remaining: number };
    totalAmount: number;
    orders: {
      id: string;
      discountAmount?: string | number;
      orderNumber?: string | null;
      grandTotal?: string | number | null;
    }[];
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

export function PaymentMethodDialog({
  review,
  editor,
  onEditDiscount,
  onSplit,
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
    setShouldPrintReceipt(review?.checkoutRules?.printReceiptByDefault ?? true);
    setReceivedAmount(review ? Math.ceil(review.totalAmount).toString() : "");
  }, [review]);

  const amount = review?.totalAmount ?? 0;
  const savings = review?.orders.reduce((sum, o) => sum + Number(o.discountAmount ?? 0), 0) ?? 0;
  const canPay = Boolean(review?.orders.length);
  const cash = reviewCash(receivedAmount, amount);
  const cashError =
    cash.missing == null
      ? "Enter a positive amount with up to two decimal places."
      : cash.missing > 0
        ? formatPaymentAmount(cash.missing) + " still due"
        : undefined;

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
          {review?.split ? "Close and keep recorded shares" : "Cancel"}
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
            {savings > 0 && (
              <p className="mb-2 flex justify-between text-sm text-primary">
                <span>Discount included</span>
                <span>{formatPaymentAmount(-savings)}</span>
              </p>
            )}
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {review?.split ? "Original bill total" : "Total"}
            </p>
            <p className="mt-1 text-2xl font-semibold">{formatPaymentAmount(amount)}</p>
          </div>

          {editor ?? (
            <div className="mt-5 grid gap-3">
              {onSplit && (
                <Button variant="outline" disabled={loading} onClick={onSplit}>
                  Split payment
                </Button>
              )}
              {onEditDiscount && (
                <Button type="button" variant="outline" disabled={loading} onClick={onEditDiscount}>
                  Discounts &amp; promotions
                </Button>
              )}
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
                disabled={loading || review?.checkoutRules?.acceptCash === false}
                variant={selectedMethod === "CASH" ? "primary" : "secondary"}
                aria-pressed={selectedMethod === "CASH"}
              >
                Cash
              </Button>
              {selectedMethod === "CASH" && (
                <div className="rounded-xl border border-border bg-muted/20 p-4">
                  <FormField id="received-cash" label="Received amount" error={cashError}>
                    <Input
                      inputMode="decimal"
                      value={receivedAmount}
                      disabled={loading}
                      onChange={(event) => setReceivedAmount(event.target.value)}
                    />
                  </FormField>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {[amount, ...tenderSuggestions(amount)].map((value) => (
                      <Button
                        key={value}
                        type="button"
                        variant="outline"
                        disabled={loading}
                        aria-pressed={cash.received === value}
                        onClick={() => setReceivedAmount(String(value))}
                      >
                        {value === amount ? "Exact amount" : formatPaymentAmount(value)}
                      </Button>
                    ))}
                  </div>
                  <div role="status" className="mt-3 flex justify-between text-base">
                    <span className="text-muted-foreground">Change</span>
                    <span className="font-semibold">{formatPaymentAmount(cash.change)}</span>
                  </div>
                  <Button
                    type="button"
                    onClick={() => onConfirm("CASH", cash.received, shouldPrintReceipt)}
                    disabled={loading || !cash.valid}
                    className="mt-3 w-full"
                    busy={loading}
                  >
                    {demoMode ? "Simulate Cash" : "Confirm Cash"}
                  </Button>
                </div>
              )}
              <Button
                type="button"
                onClick={() => setSelectedMethod("PROMPTPAY")}
                aria-pressed={selectedMethod === "PROMPTPAY"}
                disabled={loading || review?.checkoutRules?.acceptPromptPay === false}
                variant={selectedMethod === "PROMPTPAY" ? "primary" : "secondary"}
              >
                {demoMode ? "Simulate PromptPay" : "QR / PromptPay"}
              </Button>
              {selectedMethod === "PROMPTPAY" && (
                <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                  <p className="text-sm">
                    {demoMode
                      ? "Simulated transfer"
                      : "Verify the transfer in the shop’s account before recording payment."}{" "}
                    <strong>{formatPaymentAmount(amount)}</strong>
                  </p>
                  <Button
                    type="button"
                    onClick={() => onConfirm("PROMPTPAY", undefined, shouldPrintReceipt)}
                    disabled={loading}
                    busy={loading}
                    className="w-full"
                  >
                    {demoMode ? "Confirm simulation" : "Confirm PromptPay received"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </DialogFrame>
  );
}
