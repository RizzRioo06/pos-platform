import type { CustomerMetrics, LoyaltyMetrics, ReportInsights } from "../../../api/reportApi";
import { formatCurrency } from "../../../utils/format";
import { pointMetrics, pointValue } from "../lib/reportInsights";

function BuyerActivity({
  customers,
  prior,
}: {
  customers: CustomerMetrics;
  prior: ReportInsights["prior"];
}) {
  return (
    <section className="min-w-0 space-y-4">
      <h4 className="font-semibold">Customer activity</h4>
      {customers.buyers > 0 ? (
        <div className="space-y-2">
          <p>
            <strong className="text-xl tabular-nums">{customers.buyers.toLocaleString()}</strong>{" "}
            distinct {customers.buyers === 1 ? "buyer" : "buyers"}
          </p>
          <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-muted">
            <span className="bg-primary" style={{ flexGrow: customers.firstTime }} />
            <span className="bg-primary/35" style={{ flexGrow: customers.returning }} />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span>{customers.firstTime.toLocaleString()} first-time</span>
            <span>{customers.returning.toLocaleString()} returning</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Returning buyers have a paid order before this period. Multiple orders count once per
            profile.
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground">
          {customers.unlinkedOrders
            ? "No paid orders were linked to saved customers."
            : "No paid orders in this period."}
        </p>
      )}
      <div className="space-y-1 rounded-lg bg-muted/50 p-3">
        <h5 className="font-medium">Retention from the previous period</h5>
        {!prior ? (
          <p>Previous period unavailable.</p>
        ) : customers.retentionPercent === null ? (
          <p>No linked buyers in the previous period.</p>
        ) : (
          <p>
            <strong>{customers.retentionPercent}%</strong> · {customers.retained.toLocaleString()}{" "}
            of {customers.previousBuyers.toLocaleString()}{" "}
            {customers.previousBuyers === 1 ? "buyer" : "buyers"} returned
          </p>
        )}
        {prior && (
          <p className="text-xs text-muted-foreground">
            {prior.start} – {prior.end}
          </p>
        )}
      </div>
      <dl className="space-y-2 tabular-nums">
        <div className="flex justify-between gap-2">
          <dt>Linked paid orders</dt>
          <dd>
            {customers.linkedOrders.toLocaleString()}
            {customers.linkedPercent !== null && " (" + customers.linkedPercent + "%)"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Unlinked paid orders</dt>
          <dd>{customers.unlinkedOrders.toLocaleString()}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Linked gross sales</dt>
          <dd>{formatCurrency(customers.linkedGross)}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        Counts use current profile links. Unlinked orders are excluded from buyer counts. Sales are
        shown before refunds.
      </p>
    </section>
  );
}

function LoyaltyActivity({ loyalty }: { loyalty: LoyaltyMetrics }) {
  return (
    <section className="min-w-0 space-y-3">
      <h4 className="font-semibold">Loyalty activity</h4>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(
          [
            ["New members", loyalty.enrollments],
            ["Redemptions", loyalty.redemptions],
            ["Reversals", loyalty.reversals],
          ] as const
        ).map(([label, value]) => (
          <div
            key={label}
            className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-muted/50 p-3 sm:block"
          >
            <span className="text-xs text-muted-foreground">{label}</span>
            <strong className="block text-lg tabular-nums">{value.toLocaleString()}</strong>
          </div>
        ))}
      </div>
      <h5 className="font-medium">Points balance</h5>
      <dl className="divide-y divide-border tabular-nums">
        {pointMetrics.map(([key, label]) => {
          const value = pointValue(loyalty, key);
          const balance = key === "opening" || key === "closing";
          return (
            <div key={key} className="flex justify-between gap-3 py-2 last:font-semibold">
              <dt>{label}</dt>
              <dd>
                {!balance && value > 0 ? "+" : ""}
                {value === 0 ? "0" : value.toLocaleString()}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="text-xs text-muted-foreground">
        All members are included, even paused or archived profiles. Reversals appear on the day they
        were recorded.
      </p>
    </section>
  );
}

export function CustomerInsights({
  customers,
  loyalty,
  prior,
}: {
  customers: CustomerMetrics;
  loyalty: LoyaltyMetrics;
  prior: ReportInsights["prior"];
}) {
  return (
    <details className="border-t border-border pt-3">
      <summary className="cursor-pointer font-medium">Customer retention and loyalty</summary>
      <div className="mt-4 grid gap-6 text-sm xl:grid-cols-2">
        <BuyerActivity customers={customers} prior={prior} />
        <LoyaltyActivity loyalty={loyalty} />
      </div>
      {loyalty.rewards.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-right text-sm tabular-nums">
            <caption className="pb-2 text-left font-semibold">
              Top 10 rewards by redemption count
            </caption>
            <thead className="text-xs text-muted-foreground">
              <tr>
                {["Reward", "Redemptions", "Reversals", "Net points spent"].map((label) => (
                  <th key={label} scope="col" className="px-2 py-2 first:text-left">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loyalty.rewards.map((row) => (
                <tr key={row.name}>
                  <th scope="row" className="min-w-28 break-words px-2 py-2 text-left font-medium">
                    {row.name}
                  </th>
                  <td className="px-2">{row.redemptions.toLocaleString()}</td>
                  <td className="px-2">{row.reversals.toLocaleString()}</td>
                  <td className="px-2">{row.pointsSpent.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
