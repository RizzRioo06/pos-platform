import { useState } from "react";
import { Link } from "react-router-dom";
import type { StockPlan, SupplierPerformance } from "../../../api/productStockApi";
import { formatCurrency } from "../../../utils/format";

function Comparison({
  label,
  current,
  previous,
  money = false,
}: {
  label: string;
  current: number;
  previous: number;
  money?: boolean;
}) {
  const format = (value: number) =>
    money ? formatCurrency(value / 100) : value.toLocaleString("en-US");
  const delta = current - previous;
  return (
    <div className="min-w-0 break-words rounded-xl border border-border bg-card p-4 tabular-nums">
      <h3 className="text-sm text-muted-foreground">{label}</h3>
      <p className="mt-1 text-xl font-semibold">{format(current)}</p>
      <p className="text-xs text-muted-foreground">
        Previously {format(previous)} ·{" "}
        {delta === 0 ? "No change" : (delta > 0 ? "+" : "−") + format(Math.abs(delta))}
      </p>
    </div>
  );
}

function SupplierCard({ row }: { row: SupplierPerformance }) {
  const total = row.currentOrders + row.previousOrders;
  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="min-w-0 break-words font-semibold">
          {row.name}
          {!row.isActive && " · Archived"}
        </h3>
        <Link className="text-primary underline" to={"/admin/suppliers?deliveries=" + row.id}>
          Delivery history
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <p className="font-medium">
            {row.completedOrders} of {total} orders filled
          </p>
          <p className="text-xs text-muted-foreground">
            {row.receivedUnits} units delivered · {row.openUnits} open · {row.closedShortUnits}{" "}
            closed short
          </p>
        </div>
        <div>
          <p className="font-medium">
            {row.averageDays === null
              ? "No delivery estimate"
              : row.averageDays.toLocaleString("en-US", { maximumFractionDigits: 1 }) +
                " days on average"}
          </p>
          <p className="text-xs text-muted-foreground">
            Order to final receipt · Based on {row.timedOrders}{" "}
            {row.timedOrders === 1 ? "order" : "orders"}
          </p>
        </div>
        <div>
          <p className="font-medium">{formatCurrency(Number(row.currentValue))} ordered</p>
          <p className="text-xs text-muted-foreground">
            Previous period · {formatCurrency(Number(row.previousValue))}
          </p>
        </div>
      </div>
    </article>
  );
}

export function PurchasingTrends({ plan }: { plan: StockPlan }) {
  const [supplier, setSupplier] = useState("");
  const { suppliers, previousStart, previousEnd } = plan.purchasing;
  const selected = suppliers.find((row) => row.id === supplier);
  const rows = selected ? [selected] : suppliers;
  const totals = rows.reduce(
    (total, row) => ({
      currentOrders: total.currentOrders + row.currentOrders,
      previousOrders: total.previousOrders + row.previousOrders,
      currentUnits: total.currentUnits + row.currentUnits,
      previousUnits: total.previousUnits + row.previousUnits,
      currentValue: total.currentValue + Math.round(Number(row.currentValue) * 100),
      previousValue: total.previousValue + Math.round(Number(row.previousValue) * 100),
    }),
    {
      currentOrders: 0,
      previousOrders: 0,
      currentUnits: 0,
      previousUnits: 0,
      currentValue: 0,
      previousValue: 0,
    },
  );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Purchasing trends</h2>
        {!!suppliers.length && (
          <select
            className="max-w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            aria-label="Purchasing supplier"
            value={selected?.id ?? ""}
            onChange={(e) => setSupplier(e.target.value)}
          >
            <option value="">All suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isActive ? "" : " (archived)"}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Orders placed {plan.start} to {plan.end} compared with {previousStart} to {previousEnd} (
        {plan.timeZone}). Values include the full amounts originally ordered, even if closed short.
      </p>
      {!rows.length ? (
        <p role="status">No purchase orders in either period. Today’s orders appear tomorrow.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Comparison
              label="Order value"
              current={totals.currentValue}
              previous={totals.previousValue}
              money
            />
            <Comparison
              label="Units ordered"
              current={totals.currentUnits}
              previous={totals.previousUnits}
            />
            <Comparison
              label="Purchase orders"
              current={totals.currentOrders}
              previous={totals.previousOrders}
            />
          </div>
          <h2 className="font-semibold">Supplier performance</h2>
          <p className="text-sm text-muted-foreground">
            Delivery counts cover orders from both periods and include receipts recorded since. Only
            fully delivered orders with matching receipts contribute to the average.
          </p>
          {rows.map((row) => (
            <SupplierCard key={row.id} row={row} />
          ))}
        </>
      )}
    </section>
  );
}
