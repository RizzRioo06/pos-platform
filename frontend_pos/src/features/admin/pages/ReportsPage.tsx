import {
  Banknote,
  Calculator,
  Download,
  Package,
  Receipt,
  ShoppingCart,
  Smartphone,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ReportInsightsPanel } from "../components/ReportInsightsPanel";
import toast from "react-hot-toast";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  getDailySalesBreakdown,
  getDailyUsage,
  getIngredientUsageSummary,
  getExpensesDetail,
  getHourlySales,
  getReportInsights,
  type ReportPeriod,
  type ReportInsights,
  type InsightRequest,
  getSalesTrend,
  getStaffConsumptionReport,
  getTopItems,
} from "../../../api/reportApi";
import { listMenuAdmin } from "../../../api/menuApi";
import type {
  DailyUsageItem,
  HourlySalesPoint,
  MenuItem,
  SalesTrendPoint,
  TopItemReport,
} from "../../../types/domain";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Tooltip } from "../../../shared/ui/Tooltip";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "../../../shared/ui/chart";
import {
  type PdfDocLike,
  loadPdfTools,
  downloadReportPdf,
  renderHtmlReportToPdf,
} from "../lib/reportPdf";
import {
  type ExportLanguage,
  REPORT_LABELS,
  escapeHtml,
  buildHtmlTable,
  buildHtmlSection,
  formatUsageQuantity,
  buildStaffConsumptionTable,
} from "../lib/reportTables";
import { CURRENCY_CODE, formatCurrency, formatReportAmount as pdfFmt } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

const salesTrendConfig = {
  revenue: { label: "Gross sales", color: "#2563eb" },
};

const hourlySalesConfig = {
  sales: { label: "Sales", color: "#16a34a" },
};

export function ReportsPage() {
  const [period, setPeriod] = useState<ReportPeriod>("today");
  const [request, setRequest] = useState<InsightRequest>({ period: "today" });
  const [snapshot, setSnapshot] = useState<{
    request: InsightRequest;
    data: ReportInsights | null;
  }>();
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [hourlyDate, setHourlyDate] = useState("");
  const [trendItemId, setTrendItemId] = useState("all");
  const [detailsState, setDetailsState] = useState<"loading" | "ready" | "error">("loading");
  const [topItems, setTopItems] = useState<TopItemReport[]>([]);
  const [salesTrend, setSalesTrend] = useState<SalesTrendPoint[]>([]);
  const [hourlySales, setHourlySales] = useState<HourlySalesPoint[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [trendState, setTrendState] = useState<"loading" | "ready" | "error">("loading");
  const [hourlyState, setHourlyState] = useState<"loading" | "ready" | "error">("loading");
  const [dailyUsage, setDailyUsage] = useState<DailyUsageItem[]>([]);
  const [exportLanguage, setExportLanguage] = useState<ExportLanguage>("EN");
  const loading = snapshot?.request !== request;
  const report = loading ? null : snapshot?.data;
  const summary = report?.summary;
  const startDate = report?.start ?? "";
  const endDate = report?.end ?? "";
  const pendingRange =
    period === "custom" &&
    (request.period !== "custom" || request.start !== draftStart || request.end !== draftEnd);

  useEffect(() => {
    let active = true;
    void listMenuAdmin()
      .then((data) => {
        if (active) setMenuItems(data ?? []);
      })
      .catch(() => {
        if (active) setMenuItems([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getReportInsights(request, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot({ request, data });
        setHourlyDate(data.end);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSnapshot({ request, data: null });
        toast.error(getErrorMessage(error, "Unable to load report data"));
      });
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (!report) return;
    let active = true;
    void Promise.all([getTopItems(report.start, report.end), getDailyUsage(report.today)])
      .then(([items, usage]) => {
        if (!active) return;
        setDetailsState("ready");
        setTopItems(items ?? []);
        setDailyUsage(usage ?? []);
      })
      .catch((error) => {
        if (!active) return;
        setDetailsState("error");
        setTopItems([]);
        setDailyUsage([]);
        toast.error(getErrorMessage(error, "Unable to load item details"));
      });
    return () => {
      active = false;
    };
  }, [report]);

  useEffect(() => {
    if (!report) return;
    let active = true;
    void getSalesTrend({
      start: report.start,
      end: report.end,
      itemId: trendItemId === "all" ? undefined : trendItemId,
    })
      .then((rows) => {
        if (active) {
          setSalesTrend(rows ?? []);
          setTrendState("ready");
        }
      })
      .catch((error) => {
        if (!active) return;
        setTrendState("error");
        setSalesTrend([]);
        toast.error(getErrorMessage(error, "Unable to load sales trend"));
      });
    return () => {
      active = false;
    };
  }, [report, trendItemId]);

  useEffect(() => {
    if (!report || !hourlyDate) return;
    let active = true;
    void getHourlySales(hourlyDate)
      .then((rows) => {
        if (active) {
          setHourlySales(rows ?? []);
          setHourlyState("ready");
        }
      })
      .catch((error) => {
        if (!active) return;
        setHourlyState("error");
        setHourlySales([]);
        toast.error(getErrorMessage(error, "Unable to load hourly sales"));
      });
    return () => {
      active = false;
    };
  }, [report, hourlyDate]);

  const applyReport = (next: InsightRequest) => {
    setDetailsState("loading");
    setTrendState("loading");
    setHourlyState("loading");
    setTopItems([]);
    setDailyUsage([]);
    setSalesTrend([]);
    setHourlySales([]);
    setRequest(next);
  };

  const selectPeriod = (next: ReportPeriod) => {
    setPeriod(next);
    if (next === "custom") {
      setDraftStart(startDate);
      setDraftEnd(endDate);
    } else applyReport({ period: next });
  };

  const [exporting, setExporting] = useState(false);
  const [showCostDialog, setShowCostDialog] = useState(false);
  const [opCosts, setOpCosts] = useState({
    salary: "",
    rental: "",
    water: "",
    electric: "",
  });
  const [extraCosts, setExtraCosts] = useState<{ label: string; amount: string }[]>([]);

  const parseAmt = (v: string) => Math.max(0, Number(v) || 0);

  const pdfSection = (
    doc: PdfDocLike,
    title: string,
    y: number,
    fontFamily: string,
    language: ExportLanguage,
  ): number => {
    const pageH = doc.internal.pageSize.height;
    if (y + 16 > pageH - 15) {
      doc.addPage();
      y = 14;
    }
    doc.setFontSize(11);
    doc.setFont(fontFamily, language === "EN" ? "bold" : "normal");
    doc.text(title, 14, y);
    return y + 4;
  };

  const handleExport = () => {
    if (!summary) {
      toast.error("No data to export");
      return;
    }
    if (period !== "today") {
      setShowCostDialog(true);
      return;
    }
    void doExport(opCosts);
  };

  const doExport = async (costs: typeof opCosts) => {
    setShowCostDialog(false);
    setExporting(true);

    try {
      const { jsPDF, autoTable } = await loadPdfTools();
      const labels = REPORT_LABELS[exportLanguage];
      const retail = summary?.retail;
      const retailRows = retail
        ? [
            [labels.retailSales, pdfFmt(retail.sales)],
            [labels.retailCost, pdfFmt(retail.knownCost)],
            ...(retail.estimatedGrossProfit === null
              ? [[labels.unpriced, String(retail.unknownUnits)]]
              : [[labels.retailGross, pdfFmt(retail.estimatedGrossProfit)]]),
          ]
        : [];
      const emphasize = (text: string) =>
        exportLanguage === "EN" ? { content: text, styles: { fontStyle: "bold" as const } } : text;
      const isDaily = period === "today";
      const [expDetail, dailyBreakdown, ingredientUsageRows, staffConsumption] = await Promise.all([
        getExpensesDetail(startDate, endDate),
        isDaily ? Promise.resolve([]) : getDailySalesBreakdown(startDate, endDate),
        getIngredientUsageSummary(startDate, endDate),
        getStaffConsumptionReport(startDate, endDate),
      ]);
      const staffConsumptionRows = staffConsumption ?? [];
      const staffConsumptionTable = buildStaffConsumptionTable(
        staffConsumptionRows,
        labels,
        isDaily,
        pdfFmt,
      );

      const ingredientUsageCount = ingredientUsageRows.length;
      const ingredientUsageGrandTotal = ingredientUsageRows.reduce(
        (sum, row) => sum + row.totalCost,
        0,
      );

      const doc = new jsPDF();
      const nextTableY = () => {
        const table = (doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable;
        if (!table) throw new Error("Report table was not rendered");
        return table.finalY + 8;
      };
      const invTotal =
        ingredientUsageGrandTotal > 0
          ? ingredientUsageGrandTotal
          : expDetail.inventory.reduce((s, e) => s + e.amount, 0);
      const otherTotal = expDetail.other.reduce((s, e) => s + e.amount, 0);

      if (exportLanguage === "MM") {
        const grossProfit = summary!.net_sales - invTotal;
        const opRows: [string, string][] = [
          [labels.salary, pdfFmt(parseAmt(costs.salary))],
          [labels.rentalCost, pdfFmt(parseAmt(costs.rental))],
          [labels.waterBill, pdfFmt(parseAmt(costs.water))],
          [labels.electricBill, pdfFmt(parseAmt(costs.electric))],
          ...extraCosts
            .filter((e) => e.label.trim() && parseAmt(e.amount) > 0)
            .map((e) => [e.label.trim(), pdfFmt(parseAmt(e.amount))] as [string, string]),
        ];
        const totalOpCost = opRows.reduce((sum, [, amt]) => {
          const num = parseFloat(amt.replace(/[^0-9.-]/g, ""));
          return sum + (Number.isNaN(num) ? 0 : num);
        }, 0);
        const opProfit = grossProfit - totalOpCost;

        const htmlSections: string[] = [];
        htmlSections.push(`
          <div style="padding: 8px 0 0;">
            <h1 style="margin: 0; font-size: 24px; font-weight: 700;">Report</h1>
            <p style="margin: 10px 0 0; font-size: 13px;">
              ${escapeHtml(
                isDaily
                  ? `${labels.date}: ${startDate}`
                  : `${labels.period}: ${startDate} ${labels.to} ${endDate}`,
              )}
            </p>
          </div>
        `);

        htmlSections.push(
          buildHtmlSection(
            labels.sale,
            buildHtmlTable(
              [labels.summary, labels.value],
              [
                [labels.revenue, pdfFmt(summary!.revenue)],
                [labels.refunds, pdfFmt(summary!.refunds)],
                [labels.netSales, pdfFmt(summary!.net_sales)],
                ...retailRows,
                [labels.expenses, pdfFmt(summary!.expenses)],
                [labels.profit, pdfFmt(summary!.profit)],
                [labels.totalOrders, String(summary!.total_orders)],
                [labels.avgOrderValue, pdfFmt(summary!.avg_order_value)],
                [labels.cashSales, pdfFmt(summary!.cash_sales)],
                [labels.promptPaySales, pdfFmt(summary!.bank_sales)],
              ],
            ),
          ),
        );

        if (topItems.length > 0) {
          htmlSections.push(
            buildHtmlSection(
              labels.topSellingItems,
              buildHtmlTable(
                [labels.rank, labels.item, labels.qtySold, labels.revenue],
                topItems.map((item) => [
                  String(item.rank),
                  item.product,
                  String(item.units_sold),
                  pdfFmt(item.revenue),
                ]),
              ),
            ),
          );
        }

        if (!isDaily) {
          const activeDays = dailyBreakdown.filter((d) => d.total > 0);
          const grandCash = dailyBreakdown.reduce((s, d) => s + d.cash, 0);
          const grandBank = dailyBreakdown.reduce((s, d) => s + d.bank, 0);
          const grandTotal = grandCash + grandBank;
          htmlSections.push(
            buildHtmlSection(
              labels.saleSummary,
              buildHtmlTable(
                [labels.date, labels.cashSales, labels.promptPaySales, labels.totalIncome],
                [
                  ...activeDays.map((d) => [
                    d.date,
                    pdfFmt(d.cash),
                    pdfFmt(d.bank),
                    pdfFmt(d.total),
                  ]),
                  [labels.total, pdfFmt(grandCash), pdfFmt(grandBank), pdfFmt(grandTotal)],
                ],
              ),
            ),
          );
        }

        if (ingredientUsageRows.length > 0) {
          htmlSections.push(
            buildHtmlSection(
              labels.ingredientUsageSummary,
              buildHtmlTable(
                [labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost],
                [
                  ...ingredientUsageRows.map((row) => [
                    row.name,
                    formatUsageQuantity(row.quantity, row.unit),
                    pdfFmt(row.avgUnitCost),
                    pdfFmt(row.totalCost),
                  ]),
                  [labels.totalIngredientsUsed, String(ingredientUsageCount), "", ""],
                  [labels.grandTotalUsageCost, "", "", pdfFmt(ingredientUsageGrandTotal)],
                ],
              ),
            ),
          );
        }

        if (staffConsumptionRows.length > 0) {
          htmlSections.push(
            buildHtmlSection(
              labels.staffConsumption,
              buildHtmlTable(staffConsumptionTable.headers, staffConsumptionTable.rows),
            ),
          );
        }

        htmlSections.push(
          buildHtmlSection(
            labels.expenseBreakdown,
            buildHtmlTable(
              [labels.item, labels.amount],
              [
                [labels.ingredientUsageCost, pdfFmt(invTotal)],
                [labels.otherExpenses, pdfFmt(otherTotal)],
                [labels.total, pdfFmt(invTotal + otherTotal)],
              ],
            ),
          ),
        );

        htmlSections.push(
          buildHtmlSection(
            labels.otherExpenses,
            buildHtmlTable(
              isDaily ? [labels.name, labels.amount] : [labels.date, labels.name, labels.amount],
              [
                ...(isDaily
                  ? expDetail.other.map((e) => [e.name, pdfFmt(e.amount)])
                  : expDetail.other.map((e) => [e.date, e.name, pdfFmt(e.amount)])),
                ...(isDaily
                  ? [[labels.total, pdfFmt(otherTotal)]]
                  : [["", labels.total, pdfFmt(otherTotal)]]),
              ],
            ),
          ),
        );

        if (!isDaily) {
          htmlSections.push(
            buildHtmlSection(
              labels.profitSummary,
              buildHtmlTable(
                [labels.item, labels.amount],
                [
                  [labels.netSales, pdfFmt(summary!.net_sales)],
                  [labels.ingredientUsageCost, pdfFmt(invTotal)],
                  [labels.grossProfit, pdfFmt(grossProfit)],
                  ...opRows,
                  [labels.totalOperationCost, pdfFmt(totalOpCost)],
                  [labels.operationProfit, pdfFmt(opProfit)],
                ],
              ),
            ),
          );
        }

        await renderHtmlReportToPdf(
          doc,
          `<main style="padding: 18px 20px; background: #ffffff;">${htmlSections.join("")}</main>`,
        );

        const filename = isDaily
          ? `report_daily_${startDate}.pdf`
          : `report_${startDate}_to_${endDate}.pdf`;
        const result = await downloadReportPdf(doc, filename);
        toast.success(result === "saved" ? "PDF saved to Downloads" : "PDF downloaded");
        return;
      }

      const pdfFont = "helvetica";
      // If any exported content contains Myanmar characters, render via HTML->canvas->PDF
      // which supports embedding a Myanmar-capable font. This fixes missing Burmese
      // text when choosing Export EN for mixed-language data.
      const containsMyanmar = (s?: string) => !!s && /[\u1000-\u109F]/.test(s);
      const dataStringsToCheck: string[] = [];
      dataStringsToCheck.push(...topItems.map((t) => t.product));
      dataStringsToCheck.push(...expDetail.other.map((e) => e.name));
      dataStringsToCheck.push(...ingredientUsageRows.map((r) => r.name));
      dataStringsToCheck.push(...staffConsumptionRows.map((r) => r.menuItem));
      // also check operation extra labels
      dataStringsToCheck.push(...extraCosts.map((e) => e.label));

      const hasMyanmar = dataStringsToCheck.some((v) => containsMyanmar(v));
      if (hasMyanmar) {
        const opRows: [string, string][] = [
          [labels.salary, pdfFmt(parseAmt(costs.salary))],
          [labels.rentalCost, pdfFmt(parseAmt(costs.rental))],
          [labels.waterBill, pdfFmt(parseAmt(costs.water))],
          [labels.electricBill, pdfFmt(parseAmt(costs.electric))],
          ...extraCosts
            .filter((e) => e.label.trim() && parseAmt(e.amount) > 0)
            .map((e) => [e.label.trim(), pdfFmt(parseAmt(e.amount))] as [string, string]),
        ];
        const totalOpCost = opRows.reduce((sum, [, amt]) => {
          const num = parseFloat((amt || "").replace(/[^0-9.-]/g, ""));
          return sum + (Number.isNaN(num) ? 0 : num);
        }, 0);
        const htmlSections: string[] = [];
        htmlSections.push(`
          <div style="padding: 8px 0 0;">
            <h1 style="margin: 0; font-size: 24px; font-weight: 700;">Report</h1>
            <p style="margin: 10px 0 0; font-size: 13px;">
              ${escapeHtml(isDaily ? `${labels.date}: ${startDate}` : `${labels.period}: ${startDate} ${labels.to} ${endDate}`)}
            </p>
          </div>
        `);

        htmlSections.push(
          buildHtmlSection(
            labels.sale,
            buildHtmlTable(
              [labels.summary, labels.value],
              [
                [labels.revenue, pdfFmt(summary!.revenue)],
                [labels.refunds, pdfFmt(summary!.refunds)],
                [labels.netSales, pdfFmt(summary!.net_sales)],
                ...retailRows,
                [labels.expenses, pdfFmt(summary!.expenses)],
                [labels.profit, pdfFmt(summary!.profit)],
                [labels.totalOrders, String(summary!.total_orders)],
                [labels.avgOrderValue, pdfFmt(summary!.avg_order_value)],
                [labels.cashSales, pdfFmt(summary!.cash_sales)],
                [labels.promptPaySales, pdfFmt(summary!.bank_sales)],
              ],
            ),
          ),
        );

        if (topItems.length > 0) {
          htmlSections.push(
            buildHtmlSection(
              labels.topSellingItems,
              buildHtmlTable(
                [labels.rank, labels.item, labels.qtySold, labels.revenue],
                topItems.map((item) => [
                  String(item.rank),
                  item.product,
                  String(item.units_sold),
                  pdfFmt(item.revenue),
                ]),
              ),
            ),
          );
        }

        if (!isDaily) {
          const activeDays = dailyBreakdown.filter((d) => d.total > 0);
          const grandCash = dailyBreakdown.reduce((s, d) => s + d.cash, 0);
          const grandBank = dailyBreakdown.reduce((s, d) => s + d.bank, 0);
          const grandTotal = grandCash + grandBank;
          htmlSections.push(
            buildHtmlSection(
              labels.saleSummary,
              buildHtmlTable(
                [labels.date, labels.cashSales, labels.promptPaySales, labels.totalIncome],
                [
                  ...activeDays.map((d) => [
                    d.date,
                    pdfFmt(d.cash),
                    pdfFmt(d.bank),
                    pdfFmt(d.total),
                  ]),
                  [labels.total, pdfFmt(grandCash), pdfFmt(grandBank), pdfFmt(grandTotal)],
                ],
              ),
            ),
          );
        }

        if (ingredientUsageRows.length > 0) {
          htmlSections.push(
            buildHtmlSection(
              labels.ingredientUsageSummary,
              buildHtmlTable(
                [labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost],
                [
                  ...ingredientUsageRows.map((row) => [
                    row.name,
                    formatUsageQuantity(row.quantity, row.unit),
                    pdfFmt(row.avgUnitCost),
                    pdfFmt(row.totalCost),
                  ]),
                  [labels.totalIngredientsUsed, String(ingredientUsageCount), "", ""],
                  [labels.grandTotalUsageCost, "", "", pdfFmt(ingredientUsageGrandTotal)],
                ],
              ),
            ),
          );
        }

        if (staffConsumptionRows.length > 0) {
          htmlSections.push(
            buildHtmlSection(
              labels.staffConsumption,
              buildHtmlTable(staffConsumptionTable.headers, staffConsumptionTable.rows),
            ),
          );
        }

        htmlSections.push(
          buildHtmlSection(
            labels.expenseBreakdown,
            buildHtmlTable(
              [labels.item, labels.amount],
              [
                [labels.ingredientUsageCost, pdfFmt(invTotal)],
                [labels.otherExpenses, pdfFmt(otherTotal)],
                [labels.total, pdfFmt(invTotal + otherTotal)],
              ],
            ),
          ),
        );

        htmlSections.push(
          buildHtmlSection(
            labels.otherExpenses,
            buildHtmlTable(
              isDaily ? [labels.name, labels.amount] : [labels.date, labels.name, labels.amount],
              [
                ...(isDaily
                  ? expDetail.other.map((e) => [e.name, pdfFmt(e.amount)])
                  : expDetail.other.map((e) => [e.date, e.name, pdfFmt(e.amount)])),
                ...(isDaily
                  ? [[labels.total, pdfFmt(otherTotal)]]
                  : [["", labels.total, pdfFmt(otherTotal)]]),
              ],
            ),
          ),
        );

        if (!isDaily) {
          htmlSections.push(
            buildHtmlSection(
              labels.profitSummary,
              buildHtmlTable(
                [labels.item, labels.amount],
                [
                  [labels.netSales, pdfFmt(summary!.net_sales)],
                  [labels.ingredientUsageCost, pdfFmt(invTotal)],
                  [labels.grossProfit, pdfFmt(summary!.net_sales - invTotal)],
                  ...opRows,
                  [labels.totalOperationCost, pdfFmt(totalOpCost)],
                  [labels.operationProfit, pdfFmt(summary!.net_sales - invTotal - totalOpCost)],
                ],
              ),
            ),
          );
        }

        await renderHtmlReportToPdf(
          doc,
          `<main style="padding: 18px 20px; background: #ffffff;">${htmlSections.join("")}</main>`,
        );
        const filename = isDaily
          ? `report_daily_${startDate}.pdf`
          : `report_${startDate}_to_${endDate}.pdf`;
        const result = await downloadReportPdf(doc, filename);
        toast.success(result === "saved" ? "PDF saved to Downloads" : "PDF downloaded");
        setExporting(false);
        return;
      }
      const HEADER_COLOR: [number, number, number] = [41, 128, 185];
      const tableOpts = {
        theme: "striped" as const,
        styles: { fontSize: 9, font: pdfFont },
        headStyles: { fillColor: HEADER_COLOR, font: pdfFont, fontStyle: "normal" as const },
        bodyStyles: { font: pdfFont, fontStyle: "normal" as const },
      };
      let y = 14;

      // ── Title ──────────────────────────────────────────────────────────
      doc.setFontSize(16);
      doc.setFont(pdfFont, exportLanguage === "EN" ? "bold" : "normal");
      doc.text(labels.report, 14, y);
      y += 8;

      doc.setFontSize(9);
      doc.setFont(pdfFont, "normal");
      doc.text(
        isDaily
          ? `${labels.date}: ${startDate}`
          : `${labels.period}: ${startDate} ${labels.to} ${endDate}`,
        14,
        y,
      );
      y += 8;

      if (isDaily) {
        // ── DAILY FORMAT ────────────────────────────────────────────────

        // Sale
        y = pdfSection(doc, labels.sale, y, pdfFont, exportLanguage);
        autoTable(doc, {
          ...tableOpts,
          startY: y,
          head: [[labels.summary, labels.value]],
          body: [
            [labels.revenue, pdfFmt(summary!.revenue)],
            [labels.refunds, pdfFmt(summary!.refunds)],
            [labels.netSales, pdfFmt(summary!.net_sales)],
            ...retailRows,
            [labels.expenses, pdfFmt(summary!.expenses)],
            [labels.profit, pdfFmt(summary!.profit)],
            [labels.totalOrders, String(summary!.total_orders)],
            [labels.avgOrderValue, pdfFmt(summary!.avg_order_value)],
            [labels.cashSales, pdfFmt(summary!.cash_sales)],
            [labels.promptPaySales, pdfFmt(summary!.bank_sales)],
          ],
        });
        y = nextTableY();

        // Top Selling Items
        if (topItems.length > 0) {
          y = pdfSection(doc, labels.topSellingItems, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.rank, labels.item, labels.qtySold, labels.revenue]],
            body: topItems.map((item) => [
              String(item.rank),
              item.product,
              String(item.units_sold),
              pdfFmt(item.revenue),
            ]),
          });
          y = nextTableY();
        }

        if (ingredientUsageRows.length > 0) {
          y = pdfSection(doc, labels.ingredientUsageSummary, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [
              [labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost],
            ],
            body: ingredientUsageRows.map((row) => [
              row.name,
              formatUsageQuantity(row.quantity, row.unit),
              pdfFmt(row.avgUnitCost),
              pdfFmt(row.totalCost),
            ]),
          });
          y = nextTableY();
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.summary, labels.value]],
            body: [
              [labels.totalIngredientsUsed, String(ingredientUsageCount)],
              [labels.grandTotalUsageCost, pdfFmt(ingredientUsageGrandTotal)],
            ],
          });
          y = nextTableY();
        }

        if (staffConsumptionRows.length > 0) {
          y = pdfSection(doc, labels.staffConsumption, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [staffConsumptionTable.headers],
            body: staffConsumptionTable.rows,
          });
          y = nextTableY();
        }

        // Expense Breakdown
        y = pdfSection(doc, labels.expenseBreakdown, y, pdfFont, exportLanguage);
        autoTable(doc, {
          ...tableOpts,
          startY: y,
          head: [[labels.item, labels.amount]],
          body: [
            [labels.ingredientUsageCost, pdfFmt(invTotal)],
            [labels.otherExpenses, pdfFmt(otherTotal)],
            [labels.total, pdfFmt(invTotal + otherTotal)],
          ],
        });
        y = nextTableY();

        // Other Expenses
        y = pdfSection(doc, labels.otherExpenses, y, pdfFont, exportLanguage);
        autoTable(doc, {
          ...tableOpts,
          startY: y,
          head: [[labels.name, labels.amount]],
          body: [
            ...expDetail.other.map((e) => [e.name, pdfFmt(e.amount)]),
            [labels.total, pdfFmt(otherTotal)],
          ],
        });
        y = nextTableY();
      } else {
        // ── MULTI-DAY FORMAT ─────────────────────────────────────────────

        // Sale Summary
        const activeDays = dailyBreakdown.filter((d) => d.total > 0);
        const grandCash = dailyBreakdown.reduce((s, d) => s + d.cash, 0);
        const grandBank = dailyBreakdown.reduce((s, d) => s + d.bank, 0);
        const grandTotal = grandCash + grandBank;

        y = pdfSection(doc, labels.saleSummary, y, pdfFont, exportLanguage);
        autoTable(doc, {
          ...tableOpts,
          startY: y,
          head: [[labels.date, labels.cashSales, labels.promptPaySales, labels.totalIncome]],
          body: [
            ...activeDays.map((d) => [d.date, pdfFmt(d.cash), pdfFmt(d.bank), pdfFmt(d.total)]),
            [labels.total, pdfFmt(grandCash), pdfFmt(grandBank), pdfFmt(grandTotal)],
          ],
        });
        y = nextTableY();

        if (ingredientUsageRows.length > 0) {
          y = pdfSection(doc, labels.ingredientUsageSummary, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [
              [labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost],
            ],
            body: ingredientUsageRows.map((row) => [
              row.name,
              formatUsageQuantity(row.quantity, row.unit),
              pdfFmt(row.avgUnitCost),
              pdfFmt(row.totalCost),
            ]),
          });
          y = nextTableY();
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.summary, labels.value]],
            body: [
              [labels.totalIngredientsUsed, String(ingredientUsageCount)],
              [labels.grandTotalUsageCost, pdfFmt(ingredientUsageGrandTotal)],
            ],
          });
          y = nextTableY();
        }

        if (staffConsumptionRows.length > 0) {
          y = pdfSection(doc, labels.staffConsumption, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [staffConsumptionTable.headers],
            body: staffConsumptionTable.rows,
          });
          y = nextTableY();
        }

        // Other Expenses
        y = pdfSection(doc, labels.otherExpenses, y, pdfFont, exportLanguage);
        autoTable(doc, {
          ...tableOpts,
          startY: y,
          head: [[labels.date, labels.name, labels.amount]],
          body: [
            ...expDetail.other.map((e) => [e.date, e.name, pdfFmt(e.amount)]),
            ["", labels.total, pdfFmt(otherTotal)],
          ],
        });
        y = nextTableY();

        // ── Profit Summary ───────────────────────────────────────────────
        const grossProfit = summary!.net_sales - invTotal;

        const opRows: [string, string][] = [
          [labels.salary, pdfFmt(parseAmt(costs.salary))],
          [labels.rentalCost, pdfFmt(parseAmt(costs.rental))],
          [labels.waterBill, pdfFmt(parseAmt(costs.water))],
          [labels.electricBill, pdfFmt(parseAmt(costs.electric))],
          ...extraCosts
            .filter((e) => e.label.trim() && parseAmt(e.amount) > 0)
            .map((e) => [e.label.trim(), pdfFmt(parseAmt(e.amount))] as [string, string]),
        ];

        const totalOpCost = opRows.reduce((sum, [, amt]) => {
          const num = parseFloat(amt.replace(/[^0-9.-]/g, ""));
          return sum + (isNaN(num) ? 0 : num);
        }, 0);

        const opProfit = grossProfit - totalOpCost;

        y = pdfSection(doc, labels.profitSummary, y, pdfFont, exportLanguage);
        autoTable(doc, {
          ...tableOpts,
          startY: y,
          head: [[labels.item, labels.amount]],
          body: [
            [labels.netSales, pdfFmt(summary!.net_sales)],
            [labels.ingredientUsageCost, pdfFmt(invTotal)],
            [emphasize(labels.grossProfit), emphasize(pdfFmt(grossProfit))],
            ["", ""],
            ...opRows,
            [emphasize(labels.totalOperationCost), emphasize(pdfFmt(totalOpCost))],
            [emphasize(labels.operationProfit), emphasize(pdfFmt(opProfit))],
          ],
        });
      }

      const filename = isDaily
        ? `report_daily_${startDate}.pdf`
        : `report_${startDate}_to_${endDate}.pdf`;
      const result = await downloadReportPdf(doc, filename);
      toast.success(result === "saved" ? "PDF saved to Downloads" : "PDF downloaded");
    } catch {
      toast.error("Failed to generate PDF");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Sales Reports</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Revenue, expenses, and performance by date range
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            aria-label="Report period"
            onChange={(e) => selectPeriod(e.target.value as ReportPeriod)}
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm hover:bg-muted/30"
          >
            <option value="today">Today</option>
            <option value="weekly">Last 7 Days</option>
            <option value="monthly">This Month</option>
            <option value="yearly">This Year</option>
            <option value="custom">Custom Range</option>
          </select>

          {period === "custom" && (
            <>
              <input
                type="date"
                aria-label="Report start date"
                value={draftStart}
                onChange={(e) => setDraftStart(e.target.value)}
                className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
              <span className="text-sm text-muted-foreground">to</span>
              <input
                type="date"
                aria-label="Report end date"
                value={draftEnd}
                onChange={(e) => setDraftEnd(e.target.value)}
                className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
              <button
                disabled={!draftStart || !draftEnd || draftStart > draftEnd}
                onClick={() => applyReport({ period: "custom", start: draftStart, end: draftEnd })}
                className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
              >
                Apply
              </button>
            </>
          )}

          {period !== "custom" && (
            <button
              className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted"
              disabled={loading}
              onClick={() => applyReport({ period })}
            >
              Refresh
            </button>
          )}
          <select
            value={exportLanguage}
            onChange={(e) => setExportLanguage(e.target.value as ExportLanguage)}
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm hover:bg-muted/30"
          >
            <option value="EN">Export EN</option>
            <option value="MM">Export MM</option>
          </select>

          <button
            onClick={handleExport}
            disabled={!summary || exporting || pendingRange || detailsState !== "ready"}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exporting ? "Generating..." : "Export PDF"}
          </button>
        </div>
      </div>

      {pendingRange && (
        <p role="status" className="text-sm text-muted-foreground">
          {draftStart && draftEnd && draftStart > draftEnd
            ? "Start date must come before or match the end date."
            : "Apply the custom range to update the report."}
          {report && " Showing " + startDate + " – " + endDate + "."}
        </p>
      )}
      {/* Summary cards */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : !summary ? (
        <EmptyState
          role="alert"
          title="The report could not be loaded"
          description="Check your connection and try again."
          action={
            <button className="text-primary underline" onClick={() => applyReport({ ...request })}>
              Try again
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Gross sales</p>
              <Tooltip text="Total income collected from all paid orders in the selected period.">
                <TrendingUp className="h-4 w-4 text-blue-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.revenue)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Refunds {formatCurrency(summary.refunds)} · Net sales{" "}
              {formatCurrency(summary.net_sales)}
            </p>
          </div>

          {summary.retail && (
            <section className="col-span-full order-last space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm">
              <h3 className="font-semibold">Retail cost estimate</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <p>
                  Retail net sales{" "}
                  <strong className="block">{formatCurrency(summary.retail.sales)}</strong>
                </p>
                <p>
                  {summary.retail.unknownUnits ? "Known cost of goods sold" : "Cost of goods sold"}{" "}
                  <strong className="block">{formatCurrency(summary.retail.knownCost)}</strong>
                </p>
                <p>
                  Estimated gross profit{" "}
                  <strong className="block">
                    {summary.retail.estimatedGrossProfit === null
                      ? "Unavailable"
                      : formatCurrency(summary.retail.estimatedGrossProfit)}
                  </strong>
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                Tracked merchandise only. Uses the latest delivery cost at sale. The overall profit
                calculation stays separate.
                {summary.retail.unknownUnits > 0 &&
                  " Missing unit costs on " +
                    summary.retail.unknownUnits +
                    " units across sales and adjustments."}
              </p>
            </section>
          )}

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Expenses</p>
              <Tooltip text="Total costs recorded in the selected period, including inventory purchases and other expenses.">
                <Receipt className="h-4 w-4 text-orange-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.expenses)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Period total</p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Net sales less expenses</p>
              {summary.profit < 0 ? (
                <Tooltip text="Net loss for the period. Net sales are lower than total expenses.">
                  <TrendingDown className="h-4 w-4 text-destructive" />
                </Tooltip>
              ) : (
                <Tooltip text="Net sales minus recorded expenses. The retail cost estimate is separate.">
                  <TrendingUp className="h-4 w-4 text-green-500" />
                </Tooltip>
              )}
            </div>
            <p
              className={`mt-2 text-2xl font-semibold ${summary.profit < 0 ? "text-destructive" : "text-success"}`}
            >
              {formatCurrency(summary.profit)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Recorded expenses only</p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Total Orders</p>
              <Tooltip text="Number of completed and paid orders placed in the selected period.">
                <ShoppingCart className="h-4 w-4 text-purple-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{summary.total_orders}</p>
            <p className="mt-1 text-xs text-muted-foreground">Paid orders only</p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Avg Order Value</p>
              <Tooltip text="Average amount spent per order. Calculated as total revenue divided by number of orders.">
                <Calculator className="h-4 w-4 text-sky-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.avg_order_value)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Per order</p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Cash Sales</p>
              <Tooltip text="Revenue collected via cash payments in the selected period.">
                <Banknote className="h-4 w-4 text-emerald-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.cash_sales)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.cash_percentage}% of revenue
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">PromptPay & card sales</p>
              <Tooltip text="Revenue collected via PromptPay or card in the selected period.">
                <Smartphone className="h-4 w-4 text-indigo-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.bank_sales)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.bank_percentage}% of revenue
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm sm:col-span-2 md:col-span-3 lg:col-span-2">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Today's Ingredient Usage</p>
              <Tooltip text="Total amount of each ingredient consumed today from inventory, recorded via manual use entries.">
                <Package className="h-4 w-4 text-amber-500" />
              </Tooltip>
            </div>
            {detailsState === "loading" ? (
              <Skeleton className="mt-3 h-6" />
            ) : detailsState === "error" ? (
              <p role="alert">Item details unavailable.</p>
            ) : dailyUsage.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">No usage recorded today.</p>
            ) : (
              <div className="mt-3 divide-y divide-border">
                {dailyUsage.map((row) => (
                  <div key={row.ingredient_id} className="flex items-center justify-between py-1.5">
                    <span className="text-sm font-medium">{row.name}</span>
                    <span className="text-sm tabular-nums text-muted-foreground">
                      {row.quantity.toLocaleString()} {row.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {report && <ReportInsightsPanel report={report} exportDisabled={pendingRange} />}
      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Sales Trend */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h4>Sales Trend</h4>
            <select
              disabled={!report}
              aria-label="Sales trend item"
              value={trendItemId}
              onChange={(e) => {
                setSalesTrend([]);
                setTrendState("loading");
                setTrendItemId(e.target.value);
              }}
              className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
            >
              <option value="all">All Items</option>
              {menuItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nameEn}
                </option>
              ))}
            </select>
          </div>
          {loading || (report && trendState === "loading") ? (
            <Skeleton className="h-64" />
          ) : !report || trendState === "error" ? (
            <p className="text-sm text-muted-foreground">
              Sales trend unavailable. Refresh the report to retry.
            </p>
          ) : salesTrend.length === 0 ? (
            <EmptyState
              title="No trend data"
              description="Sales trend will appear after orders are completed."
            />
          ) : (
            <ChartContainer config={salesTrendConfig} className="h-64 w-full">
              <AreaChart data={salesTrend} margin={{ left: 8, right: 16 }}>
                <defs>
                  <linearGradient id="salesArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-revenue)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--color-revenue)" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="date" tickMargin={8} tick={{ fontSize: 11 }} />
                <YAxis
                  tickFormatter={(v) => formatCurrency(Number(v))}
                  width={72}
                  tick={{ fontSize: 11 }}
                />
                <ChartTooltip
                  content={<ChartTooltipContent formatter={(v) => formatCurrency(Number(v))} />}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="var(--color-revenue)"
                  fill="url(#salesArea)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ChartContainer>
          )}
        </div>

        {/* Hourly Sales */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h4>Hourly Sales</h4>
            <div className="flex items-center gap-2">
              <input
                type="date"
                disabled={!report}
                aria-label="Hourly sales date"
                value={hourlyDate}
                onChange={(e) => {
                  setHourlySales([]);
                  setHourlyState(e.target.value ? "loading" : "ready");
                  setHourlyDate(e.target.value);
                }}
                className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
              />
            </div>
          </div>
          {loading || (report && hourlyState === "loading") ? (
            <Skeleton className="h-64" />
          ) : !report || hourlyState === "error" ? (
            <p className="text-sm text-muted-foreground">
              Hourly sales unavailable. Refresh the report to retry.
            </p>
          ) : hourlySales.length === 0 ? (
            <EmptyState
              title="No hourly data"
              description="Hourly sales will appear after orders are completed."
            />
          ) : (
            <ChartContainer config={hourlySalesConfig} className="h-64 w-full">
              <BarChart data={hourlySales} margin={{ left: 8, right: 16 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="hour" tickMargin={8} tick={{ fontSize: 10 }} />
                <YAxis
                  tickFormatter={(v) => formatCurrency(Number(v))}
                  width={72}
                  tick={{ fontSize: 11 }}
                />
                <ChartTooltip
                  content={<ChartTooltipContent formatter={(v) => formatCurrency(Number(v))} />}
                />
                <Bar dataKey="sales" fill="var(--color-sales)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </div>
      </div>

      {/* Top Selling Items */}
      <div className="rounded-xl border border-border bg-card shadow-sm">
        <div className="border-b border-border px-5 py-4">
          <h4>Top Selling Items</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Ranked by units sold in the selected period
          </p>
        </div>

        {!report && !loading ? (
          <p className="p-5 text-sm text-muted-foreground">Top items unavailable.</p>
        ) : report && detailsState === "error" ? (
          <EmptyState
            title="Item data unavailable"
            role="alert"
            description="Reload the report before exporting a PDF."
            action={
              <button className="underline" onClick={() => applyReport({ ...request })}>
                Try again
              </button>
            }
          />
        ) : loading || (report && detailsState === "loading") ? (
          <Skeleton className="m-5 h-16" />
        ) : topItems.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="No sales data"
              description="Top selling items will appear once orders are processed."
            />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {topItems.map((item) => (
              <div
                key={`${item.product}-${item.rank}`}
                className="flex items-center gap-4 px-5 py-3"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {item.rank}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium">{item.product}</p>
                  <p className="text-xs text-muted-foreground">{item.units_sold} units sold</p>
                </div>
                <p className="text-sm font-semibold">{formatCurrency(item.revenue)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Operational Costs Dialog */}
      {showCostDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-hidden">
          <div className="relative w-full max-w-md rounded-xl border border-border bg-card shadow-xl">
            <button
              type="button"
              onClick={() => setShowCostDialog(false)}
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-muted/90 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="border-b border-border px-6 py-4">
              <h3 className="text-base font-semibold">Operational Costs</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Enter this period's operational costs to include in the profit summary.
              </p>
            </div>

            <div className="max-h-[60vh] space-y-3 overflow-y-auto px-6 py-4">
              {[
                { key: "salary" as const, label: "Salary" },
                { key: "rental" as const, label: "Rental Cost" },
                { key: "water" as const, label: "Water Bill" },
                { key: "electric" as const, label: "Electric Bill" },
              ].map(({ key, label }) => (
                <div key={key} className="flex items-center gap-3">
                  <label className="w-36 shrink-0 text-sm text-muted-foreground">{label}</label>
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      {CURRENCY_CODE}
                    </span>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={opCosts[key]}
                      onChange={(e) => setOpCosts((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="w-full rounded-lg border border-border bg-background py-2 pl-10 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>
              ))}

              {extraCosts.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Label"
                    value={row.label}
                    onChange={(e) =>
                      setExtraCosts((prev) =>
                        prev.map((r, idx) => (idx === i ? { ...r, label: e.target.value } : r)),
                      )
                    }
                    className="w-36 shrink-0 rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      {CURRENCY_CODE}
                    </span>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={row.amount}
                      onChange={(e) =>
                        setExtraCosts((prev) =>
                          prev.map((r, idx) => (idx === i ? { ...r, amount: e.target.value } : r)),
                        )
                      }
                      className="w-full rounded-lg border border-border bg-background py-2 pl-10 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <button
                    onClick={() => setExtraCosts((prev) => prev.filter((_, idx) => idx !== i))}
                    className="shrink-0 rounded-lg border border-border px-2 py-2 text-xs text-muted-foreground hover:bg-muted/30"
                  >
                    ✕
                  </button>
                </div>
              ))}

              <button
                onClick={() => setExtraCosts((prev) => [...prev, { label: "", amount: "" }])}
                className="mt-1 text-xs text-primary hover:underline"
              >
                + Add Other
              </button>
            </div>

            <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
              <button
                onClick={() => setShowCostDialog(false)}
                className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted/30"
              >
                Cancel
              </button>
              <button
                onClick={() => void doExport(opCosts)}
                className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground"
              >
                <Download className="h-4 w-4" />
                Generate PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
