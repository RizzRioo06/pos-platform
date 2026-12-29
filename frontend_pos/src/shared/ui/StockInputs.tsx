import { Package } from "lucide-react";

interface StockInputsProps {
  maxUnits?: number;
  hasStockTracking: boolean;
  onStockTrackingChange: (enabled: boolean) => void;
  stock: number | null | undefined;
  onStockChange: (value: number | null) => void;
  initialStock: number | null | undefined;
  onInitialStockChange: (value: number | null) => void;
}

export const StockInputs = ({
  maxUnits,
  hasStockTracking,
  onStockTrackingChange,
  stock,
  onStockChange,
  initialStock,
  onInitialStockChange,
}: StockInputsProps) => {
  return (
    <div className="space-y-3">
      {/* Toggle Stock Tracking */}
      <div className="flex items-center justify-between p-3 rounded-md border border-border bg-muted/30">
        <div className="flex items-center gap-2">
          <Package size={16} className="text-primary" />
          <div>
            <p className="text-sm font-medium">Enable Stock Tracking</p>
            <p className="text-xs text-muted-foreground">Track inventory for this item</p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Track product stock"
          role="switch"
          aria-checked={hasStockTracking}
          onClick={() => onStockTrackingChange(!hasStockTracking)}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
            hasStockTracking ? "bg-primary" : "bg-muted"
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
              hasStockTracking ? "translate-x-5" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      {/* Stock Fields - Only show when enabled */}
      {hasStockTracking && (
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border">
          {/* Restock target */}
          <div>
            <label className="block text-xs font-semibold mb-1.5 text-foreground">
              Restock target *
            </label>
            <input
              type="number"
              min="0"
              max={maxUnits}
              aria-label="Restock target"
              value={initialStock ?? ""}
              onChange={(e) => onInitialStockChange(e.target.value ? Number(e.target.value) : null)}
              placeholder="e.g., 50"
              className="w-full px-3 py-2 rounded border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <p className="text-xs text-muted-foreground mt-1">Target quantity after restocking</p>
          </div>

          {/* Current Stock */}
          <div>
            <label className="block text-xs font-semibold mb-1.5 text-foreground">
              Current Stock *
            </label>
            <input
              type="number"
              min="0"
              max={maxUnits}
              aria-label="Current stock"
              value={stock ?? ""}
              onChange={(e) => onStockChange(e.target.value ? Number(e.target.value) : null)}
              placeholder="e.g., 45"
              className="w-full px-3 py-2 rounded border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <p className="text-xs text-muted-foreground mt-1">Auto-marks unavailable at 0</p>
          </div>
        </div>
      )}
    </div>
  );
};
