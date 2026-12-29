import { ProfitabilityPanel } from "./ProfitabilityPanel";
import { CustomerInsights } from "./CustomerInsights";
import { useState } from "react";
import toast from "react-hot-toast";
import { Download } from "lucide-react";
import type { ReportInsights } from "../../../api/reportApi";
import { deployment } from "../../../config/runtime";
import { saveBlobAsFile } from "../../../utils/fileDownload";
import { CURRENCY_CODE, formatCurrency } from "../../../utils/format";
import { comparisonMetrics, insightsCsv, periodChange } from "../lib/reportInsights";
import { Button } from "../../../shared/ui/Button";

function ReportTable({
  headers,
  rows,
  caption,
}: {
  headers: string[];
  rows: string[][];
  caption: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            {headers.map((column) => (
              <th className="whitespace-nowrap px-2 py-2 font-medium first:text-left" key={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, i) => (
                <td
                  className="whitespace-nowrap px-2 py-2.5 first:whitespace-normal first:break-words first:text-left first:font-medium"
                  key={i}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportInsightsPanel({
  report,
  exportDisabled,
}: {
  report: ReportInsights;
  exportDisabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const { summary, prior, valuation, topSkus, cashiers } = report;
  const timestamp = new Date(report.asOf).toLocaleString("en-GB", {
    timeZone: report.timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  async function download() {
    setBusy(true);
    try {
      const csv = insightsCsv(report, CURRENCY_CODE, deployment.demoMode);
      const filename =
        (deployment.demoMode ? "DEMO_" : "") +
        "sales_" +
        report.start +
        "_to_" +
        report.end +
        ".csv";
      await saveBlobAsFile(new Blob([csv], { type: "text/csv" }), filename);
    } catch {
      toast.error("Could not save the CSV report.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-label="Business insights"
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Business insights</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {report.start} – {report.end} · {report.timeZone}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Discounts applied · {formatCurrency(summary.discounts ?? 0)}. Gross sales already
            reflect these savings.
          </p>
        </div>
        <Button variant="outline" onClick={download} busy={busy} disabled={busy || exportDisabled}>
          <Download className="h-4 w-4" /> Export CSV
        </Button>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0">
          {prior ? (
            <>
              <h4 className="text-sm font-semibold">
                Previous period · {prior.start} – {prior.end}
              </h4>
              <ReportTable
                caption="Change from previous period"
                headers={["Metric", "Selected", "Previous", "Change"]}
                rows={comparisonMetrics.map(([key, label]) => {
                  const format = (value: number) =>
                    key === "total_orders" ? String(value) : formatCurrency(value);
                  const delta = periodChange(summary[key] ?? 0, prior.summary[key] ?? 0);
                  const change = (delta.difference > 0 ? "+" : "") + format(delta.difference);
                  return [
                    label,
                    format(summary[key]),
                    format(prior.summary[key]),
                    change + (delta.percent == null ? "" : " (" + delta.percent + "%)"),
                  ];
                })}
              />
            </>
          ) : (
            <p>Previous period unavailable for this range.</p>
          )}
        </div>
        <div className="space-y-3 rounded-lg bg-muted/50 p-4">
          <h4 className="font-semibold">Merchandise on hand</h4>
          <p className="text-xs text-muted-foreground">
            Current stock · {timestamp} · {report.timeZone}
          </p>
          <div>
            <p className="text-sm text-muted-foreground">
              {valuation.totalValue == null ? "Known cost only" : "Estimated stock value"}
            </p>
            <strong className="text-2xl tabular-nums">
              {formatCurrency(valuation.knownValue)}
            </strong>
          </div>
          <p className="text-sm">{valuation.units.toLocaleString()} units in stock</p>
          {valuation.unpricedUnits > 0 && (
            <p className="text-sm font-medium">
              {valuation.unpricedUnits} units across {valuation.unpricedItems} items have no cost.
              Full valuation unavailable.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Uses the latest receipt for each active, tracked non-kitchen item and its current SKU.
            Includes unavailable items with stock. Ingredients are excluded.
          </p>
        </div>
      </div>
      {report.profitability && (
        <ProfitabilityPanel
          key={report.start + "/" + report.end}
          data={report.profitability}
          report={report}
          timestamp={timestamp}
        />
      )}
      {report.customers && report.loyalty && (
        <CustomerInsights
          customers={report.customers}
          loyalty={report.loyalty}
          prior={report.prior}
        />
      )}
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer font-medium">Top SKUs and cashier totals</summary>
        <p className="my-3 text-xs text-muted-foreground">
          Gross paid amounts before refunds. SKU totals exclude delivery. Cashiers are credited for
          payments they confirmed. Each split share counts as a payment. The final payer’s cashier
          gets the order count. Older sales without a recorded operator appear as unattributed.
        </p>
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="min-w-0">
            <h4 className="text-sm font-semibold">Top 10 SKUs by units</h4>
            {topSkus.length ? (
              <ReportTable
                caption="Top SKUs"
                headers={["SKU and product", "Units", "Gross sales"]}
                rows={topSkus.map((row) => [
                  row.sku + " · " + row.name,
                  String(row.units),
                  formatCurrency(row.sales),
                ])}
              />
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No paid lines with a recorded SKU.
              </p>
            )}
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-semibold">Payments by cashier</h4>
            {cashiers.length ? (
              <ReportTable
                caption="Cashiers"
                headers={["Staff", "Payments", "Orders", "Cash", "PromptPay", "Card", "Gross"]}
                rows={cashiers.map((row) => [
                  row.name,
                  String(row.payments),
                  String(row.orders),
                  formatCurrency(row.cash),
                  formatCurrency(row.promptPay),
                  formatCurrency(row.card ?? 0),
                  formatCurrency(row.gross),
                ])}
              />
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No paid orders for this period.</p>
            )}
          </div>
        </div>
      </details>
    </section>
  );
}
