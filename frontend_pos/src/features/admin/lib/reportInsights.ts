import { encodeCsv, type Cell } from "../../../utils/csv";
import type { ReportInsights, LoyaltyMetrics } from "../../../api/reportApi";
import type { ReportSummary } from "../../../types/domain";

export const usageLabels = {
  STAFF: "Staff consumption",
  WASTE: "Ingredient waste",
  DAMAGE: "Product damage",
  LOSS: "Product loss",
} as const;

export const comparisonMetrics = [
  ["revenue", "Gross sales"],
  ["discounts", "Discounts applied"],
  ["refunds", "Refunds"],
  ["net_sales", "Net sales"],
  ["expenses", "Recorded expenses"],
  ["profit", "Net sales less expenses"],
  ["total_orders", "Paid orders"],
  ["avg_order_value", "Average order"],
  ["cash_sales", "Cash"],
  ["bank_sales", "PromptPay / Card"],
] as const satisfies readonly (readonly [keyof ReportSummary, string])[];

export function periodChange(current: number, previous: number) {
  const change = Math.round(current * 100) - Math.round(previous * 100);
  return {
    difference: change / 100,
    percent: previous > 0 ? Math.round((change * 10) / previous) / 10 : null,
  };
}

export const pointMetrics = [
  ["opening", "Opening balance"],
  ["earned", "Earned on purchases"],
  ["adjustments", "Refund and link adjustments"],
  ["redeemed", "Spent on rewards"],
  ["restored", "Restored from reversals"],
  ["closing", "Closing balance"],
] as const satisfies readonly (readonly [keyof LoyaltyMetrics, string])[];

export function pointValue(loyalty: LoyaltyMetrics, key: (typeof pointMetrics)[number][0]) {
  return key === "redeemed" ? -loyalty[key] : loyalty[key];
}

export function insightsCsv(report: ReportInsights, currency: string, demo: boolean) {
  const { summary, prior, valuation } = report;
  const rows: Cell[][] = [
    [demo ? "DEMO - SIMULATED PAYMENTS" : "Sales report", currency, report.timeZone],
    ["Selected period", report.start, report.end],
    ["Previous period", prior?.start ?? null, prior?.end ?? null],
    ["Metric", "Selected", "Previous", "Change"],
    ...comparisonMetrics.map(([key, label]) => [
      label,
      summary[key] ?? 0,
      prior?.summary[key] ?? null,
      prior ? periodChange(summary[key] ?? 0, prior.summary[key] ?? 0).difference : null,
    ]),
    [],
    ["Tracked retail net sales", summary.retail?.sales ?? null],
    ["Tracked retail known cost", summary.retail?.knownCost ?? null],
    ["Tracked retail units with unknown cost", summary.retail?.unknownUnits ?? null],
    ["Tracked retail estimated gross profit", summary.retail?.estimatedGrossProfit ?? null],
    [],
    ["Merchandise on hand as of", report.asOf],
    ["Units", valuation.units],
    ["Known cost", valuation.knownValue],
    ["Unpriced units", valuation.unpricedUnits],
    ["Unpriced items", valuation.unpricedItems],
    ["Estimated total value", valuation.totalValue],
    [],
    ["Cashier", "Payments", "Paid orders", "Cash", "PromptPay", "Card", "Gross sales"],
    ...report.cashiers.map((row) => [
      row.name,
      row.payments,
      row.orders,
      row.cash,
      row.promptPay,
      row.card ?? 0,
      row.gross,
    ]),
    [],
    ["Top SKU", "Last sold name", "Gross units", "Gross sales"],
    ...report.topSkus.map((row) => [row.sku, row.name, row.units, row.sales]),
  ];
  const { customers, loyalty } = report;
  if (customers) {
    rows.push(
      [],
      ["Customer activity", "Selected period"],
      ["Distinct buyers", customers.buyers],
      ["First-time buyers", customers.firstTime],
      ["Returning buyers", customers.returning],
      ["Previous period buyers", prior ? customers.previousBuyers : null],
      ["Buyers in both periods", prior ? customers.retained : null],
      ["Retention (%)", customers.retentionPercent],
      ["Linked paid orders", customers.linkedOrders],
      ["Unlinked paid orders", customers.unlinkedOrders],
      ["Linked orders (%)", customers.linkedPercent],
      ["Linked gross sales before refunds", customers.linkedGross],
    );
  }
  if (loyalty) {
    rows.push(
      [],
      ["Loyalty activity", "Selected period"],
      ["New enrollments", loyalty.enrollments],
      ["Redemptions", loyalty.redemptions],
      ["Reversals", loyalty.reversals],
      ["Points", "Amount"],
      ...pointMetrics.map(([key, label]) => [label, pointValue(loyalty, key)]),
      [],
      ["Top 10 rewards", "Redemptions", "Reversals", "Net points spent"],
      ...loyalty.rewards.map((row) => [row.name, row.redemptions, row.reversals, row.pointsSpent]),
    );
  }
  const profit = report.profitability;
  if (profit?.history) {
    const history = profit.history;
    rows.push(
      [],
      [
        "Kitchen sales before unallocated refunds",
        "SKU",
        "Units",
        "Sales",
        "Known ingredient cost",
        "Units without history",
        "Units without recipe cost",
        "Estimated gross profit",
        "Margin (%)",
      ],
    );
    for (const d of history.dishes)
      rows.push([
        d.name,
        d.sku,
        d.units,
        d.sales,
        d.knownCost,
        d.legacyUnits,
        d.missingUnits,
        d.grossProfit,
        d.marginPercent,
      ]);
    rows.push(
      [],
      [
        "Period",
        "Kitchen sales",
        "Known cost",
        "Estimated kitchen gross profit",
        "Kitchen margin (%)",
        "Merchandise gross profit",
        "Unallocated refunds",
      ],
    );
    for (const [label, period, summary] of [
      ["Selected", history.summary, report.summary],
      ["Previous", history.prior, report.prior?.summary],
    ] as const) {
      if (!period) continue;
      const k = period.kitchen;
      rows.push([
        label,
        k.sales,
        k.knownCost,
        k.grossProfit,
        k.marginPercent,
        summary?.retail?.estimatedGrossProfit ?? null,
        period.unallocatedRefunds,
      ]);
    }
    rows.push(
      [],
      ["Period", "Use or loss", "Events", "Missing costs", "Known cost", "Estimated total"],
    );
    for (const [label, period] of [
      ["Selected", history.summary],
      ["Previous", history.prior],
    ] as const)
      for (const entry of period?.usage ?? [])
        rows.push([
          label,
          usageLabels[entry.kind],
          entry.events,
          entry.missing,
          entry.knownCost,
          entry.missing ? null : entry.knownCost,
        ]);
  }
  if (profit) {
    rows.push(
      [],
      [
        "Merchandise · selected period",
        "SKU",
        "Units sold",
        "Restocked",
        "Replacements issued",
        "Net sales",
        "Known cost",
        "Units without cost",
        "Estimated gross profit",
        "Margin (%)",
      ],
    );
    for (const p of profit.merchandise)
      rows.push([
        p.name,
        p.sku,
        p.sold,
        p.restocked,
        p.replacements,
        p.netSales,
        p.knownCost,
        p.unknownUnits,
        p.grossProfit,
        p.marginPercent,
      ]);
    rows.push(
      [],
      ["Recipe estimates as of", report.asOf],
      [
        "Dish",
        "SKU",
        "Base price",
        "Ingredients",
        "Insufficient ingredients",
        "One portion cost",
        "Price less ingredients",
        "Margin (%)",
      ],
    );
    for (const p of profit.recipes)
      rows.push([
        p.name,
        p.sku,
        p.price,
        p.ingredients,
        p.missing,
        p.cost,
        p.grossProfit,
        p.marginPercent,
      ]);
    rows.push(
      [],
      [
        "Supplier",
        "Product",
        "SKU",
        "Latest receipt (UTC)",
        "Unit cost",
        "Previous receipt (UTC)",
        "Previous cost",
        "Change",
        "Change (%)",
      ],
    );
    for (const p of profit.supplierCosts)
      rows.push([
        p.supplier,
        p.name,
        p.sku,
        p.receivedAt,
        p.cost,
        p.previousAt,
        p.previousCost,
        p.change,
        p.percent,
      ]);
    rows.push(
      [],
      ["Expense type", "Title", "Entries", "Selected", "Previous", "Change", "Change (%)"],
    );
    for (const p of profit.expenses) {
      const diff = p.previous === null ? null : periodChange(p.amount, p.previous);
      rows.push([
        p.type,
        p.title,
        p.count,
        p.amount,
        p.previous,
        diff?.difference ?? null,
        diff?.percent ?? null,
      ]);
    }
  }
  return encodeCsv(rows);
}
