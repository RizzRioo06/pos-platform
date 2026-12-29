import type { Profitability, ReportInsights } from "../../../api/reportApi";
import { formatCurrency } from "../../../utils/format";
import { periodChange, usageLabels } from "./reportInsights";

export const sections = {
  merchandise: "Merchandise",
  kitchen: "Kitchen sales",
  comparison: "Profit comparison",
  usage: "Use and losses",
  recipes: "Recipes today",
  supplierCosts: "Supplier costs",
  expenses: "Expenses",
};
export type Section = keyof typeof sections;

interface Detail {
  name: string;
  detail: string;
  fields: [string, string][];
  flag: string | null;
  link?: string;
}
interface Analysis {
  summary: string;
  note: string;
  rows: Detail[];
  link: string;
  action: string;
}

const money = (n: number | null) => (n === null ? "—" : formatCurrency(n));
const percent = (n: number | null) => (n === null ? "—" : n + "%");
const signed = (n: number | null) => (n === null ? "—" : (n > 0 ? "+" : "") + formatCurrency(n));
const label = (p: { name: string; sku: string | null }) =>
  p.sku ? p.name + " · " + p.sku : p.name;
const byType = (rows: Profitability["expenses"], type: "INVENTORY" | "OTHER") =>
  rows.reduce((sum, row) => sum + (row.type === type ? Math.round(row.amount * 100) : 0), 0) / 100;

export function analyzeProfitability(
  section: Section,
  data: Profitability,
  report: ReportInsights,
  timestamp: string,
): Analysis {
  switch (section) {
    case "kitchen": {
      const history = data.history;
      const k = history?.summary.kitchen;
      return {
        summary: !k?.units
          ? "No kitchen sales"
          : k.grossProfit === null
            ? "Incomplete costs · " + (k.legacyUnits + k.missingUnits) + " units unpriced"
            : "Estimated gross profit " +
              money(k.grossProfit) +
              " · Margin " +
              percent(k.marginPercent),
        note: "Paid kitchen lines after discounts, using ingredient costs frozen at order entry. Includes charged extras but excludes their additional costs and overhead. Bill refunds without a product allocation are shown in Profit comparison.",
        action: "Check current recipes",
        link: "/admin/recipes",
        rows: (history?.dishes ?? []).map((d) => ({
          name: label(d),
          detail: d.units + " sold",
          fields: [
            ["Sales", money(d.sales)],
            ["Known cost", money(d.knownCost)],
            ["Gross profit", money(d.grossProfit)],
            ["Margin", percent(d.marginPercent)],
          ],
          flag:
            [
              d.legacyUnits && d.legacyUnits + " without history",
              d.missingUnits && d.missingUnits + " without recipe cost",
              d.grossProfit !== null && d.grossProfit < 0 && "Ingredients exceed sales",
            ]
              .filter(Boolean)
              .join(" · ") || null,
        })),
      };
    }
    case "comparison": {
      const current = data.history?.summary;
      const prior = data.history?.prior;
      function compare(
        name: string,
        detail: string,
        now: number | null | undefined,
        before: number | null | undefined,
      ): Detail {
        const delta = now != null && before != null ? periodChange(now, before) : null;
        return {
          name,
          detail,
          fields: [
            ["Selected", money(now ?? null)],
            ["Previous", money(before ?? null)],
            ["Difference", signed(delta?.difference ?? null)],
            ["Change", percent(delta?.percent ?? null)],
          ],
          flag:
            now != null && now < 0
              ? "Negative result"
              : delta && delta.difference < 0
                ? "Below prior period"
                : null,
        };
      }
      return {
        summary: report.prior
          ? "Compared with " + report.prior.start + " – " + report.prior.end
          : "No prior period available",
        note: "Gross estimates use separate cost bases. Unallocated refunds are included in net sales once. Do not subtract inventory purchases or usage costs again. A dash means no activity or incomplete data.",
        action: "Review expenses",
        link: "/admin/expenses",
        rows: [
          compare(
            "Kitchen gross profit",
            "Estimated ingredient costs",
            current?.kitchen.grossProfit,
            prior?.kitchen.grossProfit,
          ),
          compare(
            "Merchandise gross profit",
            "Recorded sale costs and retail returns",
            report.summary.retail?.estimatedGrossProfit,
            report.prior?.summary.retail?.estimatedGrossProfit,
          ),
          {
            ...compare(
              "Unallocated refunds",
              "Split and online refunds · shop total",
              current?.unallocatedRefunds,
              prior?.unallocatedRefunds,
            ),
            flag: current?.unallocatedRefunds ? "Review bill refunds" : null,
          },
          compare(
            "Net sales less expenses",
            "Recorded expenses only",
            report.summary.profit,
            report.prior?.summary.profit,
          ),
        ],
      };
    }
    case "usage": {
      const history = data.history;
      const rows: Detail[] = [];
      for (const kind of Object.keys(usageLabels) as (keyof typeof usageLabels)[]) {
        const now = history?.summary.usage.find((r) => r.kind === kind);
        const previous = history?.prior?.usage.find((r) => r.kind === kind);
        if (!now && !previous) continue;
        const total = now?.missing ? null : (now?.knownCost ?? 0);
        const prior = !history?.prior || previous?.missing ? null : (previous?.knownCost ?? 0);
        rows.push({
          name: usageLabels[kind],
          detail: (now?.events ?? 0) + " events · " + (now?.missing ?? 0) + " unpriced",
          fields: [
            ["Known cost", money(now?.knownCost ?? 0)],
            ["Estimated total", money(total)],
            ["Previous", money(prior)],
            [
              "Difference",
              signed(
                total !== null && prior !== null ? periodChange(total, prior).difference : null,
              ),
            ],
          ],
          flag: now?.missing
            ? "Cost incomplete"
            : total !== null && prior !== null && total > prior
              ? "Cost increased"
              : null,
          link:
            kind === "STAFF"
              ? "/admin/staff-consumption"
              : kind === "WASTE"
                ? "/admin/inventory-fifo"
                : "/admin/product-stock?history=",
        });
      }
      return {
        summary: "Consumption and write-offs",
        note: "Ingredient waste uses actual batch withdrawals. Staff use, damage and losses use cost estimates at entry. Reversed staff use is excluded. These figures are separate from expenses.",
        action: "Review stock movements",
        link: "/admin/product-stock?history=",
        rows,
      };
    }
    case "merchandise": {
      const retail = report.summary.retail;
      const gross = retail?.estimatedGrossProfit;
      const margin =
        gross != null && retail && retail.sales > 0
          ? Math.round((gross * 1000) / retail.sales) / 10
          : null;
      return {
        summary: !retail
          ? "No tracked merchandise activity"
          : gross == null
            ? "Incomplete costs · " + retail.unknownUnits + " units without a cost"
            : "Estimated gross profit " +
              money(gross) +
              (margin === null ? "" : " · " + percent(margin) + " margin"),
        note: "Paid tracked merchandise after discounts and retail refunds. Exchanges stay with the original product. Check refunds and costs before changing prices. Missing costs hide profit. Margin requires positive net sales.",
        action: "Review stock costs",
        link: "/admin/product-stock?plan=1",
        rows: data.merchandise.map((p) => ({
          name: label(p),
          detail:
            p.sold + " sold · " + p.restocked + " restocked · " + p.replacements + " replacements",
          fields: [
            ["Net sales", money(p.netSales)],
            [p.unknownUnits ? "Known cost" : "Cost", money(p.knownCost)],
            ["Gross profit", money(p.grossProfit)],
            ["Margin", percent(p.marginPercent)],
          ],
          flag: p.unknownUnits
            ? "Missing cost on " + p.unknownUnits + " units"
            : p.grossProfit !== null && p.grossProfit < 0
              ? p.netSales <= 0
                ? "Review returns"
                : "Cost exceeds net sales"
              : null,
        })),
      };
    }
    case "recipes": {
      const priced = data.recipes.filter((r) => r.cost !== null).length;
      return {
        summary:
          priced +
          " of " +
          data.recipes.length +
          " dishes priced · " +
          timestamp +
          " · " +
          report.timeZone,
        note: "Current estimate for one portion at base price using the oldest remaining ingredient batches first. Excludes extras, discounts, labor and overhead. Use Kitchen sales for historical estimates.",
        action: "Review recipes",
        link: "/admin/recipes",
        rows: data.recipes.map((p) => ({
          name: label(p),
          detail: p.ingredients + " ingredients",
          fields: [
            ["Base price", money(p.price)],
            ["Ingredients", money(p.cost)],
            ["After ingredients", money(p.grossProfit)],
            ["Margin", percent(p.marginPercent)],
          ],
          flag: !p.ingredients
            ? "Recipe missing"
            : p.missing
              ? "Check stock for " + p.missing + " ingredients"
              : p.grossProfit !== null && p.grossProfit < 0
                ? "Ingredients exceed price"
                : null,
        })),
      };
    }
    case "supplierCosts": {
      const date = new Intl.DateTimeFormat("en-GB", {
        timeZone: report.timeZone,
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      return {
        summary:
          data.supplierCosts.filter((r) => (r.change ?? 0) > 0).length + " unit cost increases",
        note: "Last receipt in the selected period against the immediately preceding receipt for the same supplier, product and SKU. Check increases before reordering. Percentage change requires a positive prior cost.",
        action: "Review purchases",
        link: "/admin/purchase-orders",
        rows: data.supplierCosts.map((p) => ({
          name: label(p),
          detail:
            p.supplier +
            " · " +
            date.format(new Date(p.receivedAt)) +
            (p.previousAt ? " vs " + date.format(new Date(p.previousAt)) : " · First receipt"),
          fields: [
            ["Latest", money(p.cost)],
            ["Previous", money(p.previousCost)],
            ["Per unit", signed(p.change)],
            ["Change", percent(p.percent)],
          ],
          flag:
            p.cost === null
              ? "Missing unit cost"
              : p.previousAt && p.previousCost === null
                ? "Previous cost missing"
                : (p.change ?? 0) > 0
                  ? "Cost increased"
                  : null,
          link: "/admin/suppliers?deliveries=" + p.supplierId,
        })),
      };
    }
    case "expenses": {
      const { expenses, net_sales } = report.summary;
      const share = net_sales > 0 ? Math.round((expenses * 1000) / net_sales) / 10 : null;
      return {
        summary:
          "Inventory " +
          money(byType(data.expenses, "INVENTORY")) +
          " · Other " +
          money(byType(data.expenses, "OTHER")) +
          (share === null ? "" : " · " + percent(share) + " of net sales"),
        note: "Recorded expenses by type and title against the preceding equal period. Ingredient purchases can already be included. Keep these totals separate from recipe and merchandise costs.",
        action: "Review expenses",
        link: "/admin/expenses",
        rows: data.expenses.map((p) => {
          const delta = p.previous === null ? null : periodChange(p.amount, p.previous);
          return {
            name: p.title,
            detail: (p.type === "INVENTORY" ? "Inventory" : "Other") + " · " + p.count + " entries",
            fields: [
              ["Selected", money(p.amount)],
              ["Previous", money(p.previous)],
              ["Difference", signed(delta?.difference ?? null)],
              ["Change", percent(delta?.percent ?? null)],
            ],
            flag:
              delta && delta.difference > 0
                ? p.previous === 0
                  ? "New expense"
                  : "Spending increased"
                : null,
          };
        }),
      };
    }
  }
}
