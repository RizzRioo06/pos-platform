import type { PlanningProduct } from "../../../api/productStockApi";
import { atRisk, coverageOptions, hasDemand, type Coverage } from "../lib/replenishment";

export function ForecastControls({
  coverage,
  disabled,
  change,
}: {
  coverage: Coverage;
  disabled: boolean;
  change: (days: Coverage) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 font-medium">
        Plan for
        <select
          className="rounded-lg border border-border bg-background p-2"
          value={coverage}
          disabled={disabled}
          onChange={(e) => {
            const days = coverageOptions.find((d) => String(d) === e.target.value);
            if (days) change(days);
          }}
        >
          {coverageOptions.map((days) => (
            <option value={days} key={days}>
              {days} days
            </option>
          ))}
        </select>
      </label>
      <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">
        Suggestions cover this period plus the supplier’s average delivery time rounded up, when
        known. Incoming orders reduce the quantity. Days left use only stock on hand.
      </p>
    </div>
  );
}

export function ForecastDetails({ item }: { item: PlanningProduct }) {
  const { status, observationDays, daysLeft, leadDays } = item.forecast;
  if (!hasDemand(item))
    return (
      <p className="mt-1 text-xs text-muted-foreground">
        {status === "paused"
          ? "Unavailable for sale"
          : status === "no_sales"
            ? "No paid sales"
            : "Needs a full tracking period"}
      </p>
    );
  const days =
    daysLeft === null
      ? "Unknown"
      : daysLeft === 0
        ? "Sold out"
        : daysLeft < 1
          ? "Less than a day left"
          : daysLeft.toLocaleString("en-US", { maximumFractionDigits: 1 }) + " days left";
  return (
    <>
      <p className="mt-1 font-medium">{days}</p>
      <p className="text-xs text-muted-foreground">
        {(item.unitsSold / observationDays).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
        units/day · {leadDays === null ? "Delivery time unknown" : leadDays + " days for delivery"}
      </p>
      {status === "stockout" && <p className="text-xs">Stockouts may hide demand.</p>}
      {atRisk(item) && <p className="text-xs text-destructive">Check delivery timing</p>}
    </>
  );
}
