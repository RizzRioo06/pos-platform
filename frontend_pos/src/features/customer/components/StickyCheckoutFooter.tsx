import { Loader2, ShoppingCart } from "lucide-react";
import { formatCurrency } from "../../../utils/format";

interface StickyCheckoutFooterProps {
  total: number;
  buttonText: string;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}

export function StickyCheckoutFooter({
  total,
  buttonText,
  disabled = false,
  loading = false,
  onClick,
}: StickyCheckoutFooterProps) {
  return (
    <div className="customer-fixed-footer fixed bottom-0 left-1/2 z-40 w-full max-w-2xl -translate-x-1/2 border-t border-border bg-card p-4 shadow-lg">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs text-muted-foreground">Total</p>
          <p className="text-lg font-semibold text-primary">
            {formatCurrency(total)}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onClick}
          className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <ShoppingCart className="h-5 w-5" />
          )}
          {buttonText}
        </button>
      </div>
    </div>
  );
}
