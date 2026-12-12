import { Minus, Plus } from "lucide-react";

interface QuantitySelectorProps {
  value: number;
  onChange: (value: number) => void;
  size?: "sm" | "md";
  max?: number;
  disabled?: boolean;
}

export function QuantitySelector({
  value,
  onChange,
  size = "md",
  max,
  disabled = false,
}: QuantitySelectorProps) {
  const buttonSize = size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const canIncrease = max == null || value < max;

  return (
    <div className="inline-flex items-center rounded-full border border-border bg-card">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(Math.max(1, value - 1))}
        className={`${buttonSize} flex items-center justify-center rounded-full hover:bg-secondary`}
        aria-label="Decrease quantity"
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="w-8 text-center text-sm font-medium">{value}</span>
      <button
        type="button"
        onClick={() => {
          if (canIncrease) onChange(value + 1);
        }}
        className={`${buttonSize} flex items-center justify-center rounded-full bg-primary text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50`}
        disabled={disabled || !canIncrease}
        aria-label="Increase quantity"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
