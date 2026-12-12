import { Banknote, Calculator, Download, Package, Receipt, ShoppingCart, Smartphone, TrendingDown, TrendingUp, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  getDailySalesBreakdown,
  getDailyUsage,
  getExpensesDetail,
  getHourlySales,
  getReportSummary,
  getSalesTrend,
  getStaffConsumptionReport,
  getTopItems,
} from "../../../api/reportApi";
import { listInventoryBatchUsages } from "../../../api/inventoryApi";
import { listMenuAdmin } from "../../../api/menuApi";
import type {
  DailyUsageItem,
  HourlySalesPoint,
  InventoryBatchUsage,
  MenuItem,
  ReportSummary,
  SalesTrendPoint,
  StaffConsumptionReportRow,
  TopItemReport,
} from "../../../types/domain";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Tooltip } from "../../../shared/ui/Tooltip";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "../../../shared/ui/chart";
import { saveBlobAsFile } from "../../../utils/fileDownload";
import { deployment } from "../../../config/runtime";
import { stampDemoReport, type DemoReportDocument } from "../../../demo/report";
import { formatCurrency } from "../../../utils/format";
import { getErrorMessage } from "../../../utils/errors";

type ReportPeriod = "today" | "weekly" | "monthly" | "yearly" | "custom";
type ExportLanguage = "EN" | "MM";

const salesTrendConfig = {
  revenue: { label: "Revenue", color: "#2563eb" },
};

const hourlySalesConfig = {
  sales: { label: "Sales", color: "#16a34a" },
};

type PdfDocLike = DemoReportDocument & {
  internal: { pageSize: { height: number } };
  addPage: () => void;
  setFontSize: (size: number) => void;
  setFont: (family: string, style: string) => void;
  text: (text: string, x: number, y: number) => void;
  output: (type: "blob") => Blob;
};

type PdfFontDoc = PdfDocLike & {
  addFileToVFS: (filename: string, data: string) => void;
  addFont: (postScriptName: string, id: string, fontStyle: string) => void;
};

const loadPdfTools = async () => {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { jsPDF, autoTable };
};

const loadRasterTools = async () => {
  const [{ default: html2canvas }] = await Promise.all([import("html2canvas")]);
  return { html2canvas };
};

const downloadReportPdf = async (doc: PdfDocLike, filename: string) => {
  stampDemoReport(doc, deployment.demoMode);
  const blob = doc.output("blob");
  return saveBlobAsFile(blob, deployment.demoMode ? `DEMO_${filename}` : filename);
};

const toLocalDateInputValue = (value: Date) => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const formatUsageQuantity = (quantity: number, unit: string) =>
  `${quantity.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(quantity) ? 0 : 2,
    maximumFractionDigits: 2,
  })}${unit ? ` ${unit}` : ""}`;

const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

type IngredientUsageSummaryRow = {
  name: string;
  quantity: number;
  unit: string;
  avgUnitCost: number;
  totalCost: number;
};

const REPORT_LABELS: Record<
  ExportLanguage,
  Record<string, string>
> = {
  EN: {
    report: "Report",
    date: "Date",
    period: "Period",
    sale: "Sale",
    saleSummary: "Sale Summary",
    revenue: "Revenue",
    expenses: "Expenses",
    profit: "Profit",
    totalOrders: "Total Orders",
    avgOrderValue: "Avg Order Value",
    cashSales: "Cash Sales",
    promptPaySales: "PromptPay Sales",
    topSellingItems: "Top Selling Items",
    rank: "Rank",
    item: "Item",
    qtySold: "Qty Sold",
    ingredientUsageSummary: "Ingredient Usage Summary",
    ingredient: "Ingredient",
    quantityUsed: "Quantity Used",
    avgUnitCost: "Avg Unit Cost",
    totalUsageCost: "Total Usage Cost",
    summary: "Summary",
    value: "Value",
    totalIngredientsUsed: "Total ingredients used",
    grandTotalUsageCost: "Grand total usage cost",
    expenseBreakdown: "Expense Breakdown",
    ingredientUsageCost: "Ingredient Usage Cost",
    otherExpenses: "Other Expenses",
    staffConsumption: "Staff Consumption",
    unitPrice: "Unit Price",
    totalPrice: "Total Price",
    totalStaffCost: "Total Staff Cost",
    name: "Name",
    amount: "Amount",
    grossProfit: "Gross Profit",
    profitSummary: "Profit Summary",
    totalIncome: "Total Income",
    salary: "Salary",
    rentalCost: "Rental Cost",
    waterBill: "Water Bill",
    electricBill: "Electric Bill",
    totalOperationCost: "Total Operation Cost",
    operationProfit: "Operation Profit (Net Profit)",
    total: "Total",
    to: "to",
  },
  MM: {
    report: "Report",
    date: "ရက်စွဲ",
    period: "ကာလ",
    sale: "ရောင်းအား",
    saleSummary: "ရောင်းအား အကျဉ်းချုပ်",
    revenue: "ဝင်ငွေ",
    expenses: "ကုန်ကျစရိတ်",
    profit: "အမြတ်",
    totalOrders: "အော်ဒါ အရေအတွက်",
    avgOrderValue: "ပျမ်းမျှ အော်ဒါတန်ဖိုး",
    cashSales: "ငွေသား ရောင်းအား",
    promptPaySales: "PromptPay ရောင်းအား",
    topSellingItems: "အရောင်းကောင်းဆုံး မီနူးများ",
    rank: "အဆင့်",
    item: "ပစ္စည်း",
    qtySold: "ရောင်းရ ပမာဏ",
    ingredientUsageSummary: "ပါဝင်ပစ္စည်း အသုံးပြုမှု အကျဉ်းချုပ်",
    ingredient: "ပါဝင်ပစ္စည်း",
    quantityUsed: "အသုံးပြုထားသော ပမာဏ",
    avgUnitCost: "ပျမ်းမျှ တစ်ယူနစ် ကုန်ကျစရိတ်",
    totalUsageCost: "စုစုပေါင်း အသုံးပြုမှု ကုန်ကျစရိတ်",
    summary: "အနှစ်ချုပ်",
    value: "တန်ဖိုး",
    totalIngredientsUsed: "အသုံးပြုထားသော ပါဝင်ပစ္စည်း အရေအတွက်",
    grandTotalUsageCost: "စုစုပေါင်း အသုံးပြုမှု ကုန်ကျစရိတ်",
    expenseBreakdown: "ကုန်ကျစရိတ် အမျိုးအစားခွဲ",
    ingredientUsageCost: "ပါဝင်ပစ္စည်း အသုံးပြုမှု ကုန်ကျစရိတ်",
    otherExpenses: "အခြား ကုန်ကျစရိတ်များ",
    staffConsumption: "Staff Consumption",
    unitPrice: "Unit Price",
    totalPrice: "Total Price",
    totalStaffCost: "Total Staff Cost",
    name: "အမည်",
    amount: "ပမာဏ",
    grossProfit: "ကြမ်းအမြတ်",
    profitSummary: "အမြတ် အကျဉ်းချုပ်",
    totalIncome: "စုစုပေါင်း ဝင်ငွေ",
    salary: "လစာ",
    rentalCost: "အငှားခ",
    waterBill: "ရေဖိုး",
    electricBill: "မီးဖိုး",
    totalOperationCost: "စုစုပေါင်း လုပ်ငန်းလည်ပတ် ကုန်ကျစရိတ်",
    operationProfit: "လုပ်ငန်းအမြတ် (နောက်ဆုံးအမြတ်)",
    total: "စုစုပေါင်း",
    to: "မှ",
  },
};

const renderHtmlReportToPdf = async (
  doc: PdfDocLike & {
    addImage: (
      imageData: string,
      format: string,
      x: number,
      y: number,
      width: number,
      height: number,
      alias?: string,
      compression?: string,
    ) => void;
    internal: {
      pageSize: {
        getWidth?: () => number;
        getHeight?: () => number;
        width?: number;
        height?: number;
      };
    };
  },
  html: string,
) => {
  const { html2canvas } = await loadRasterTools();
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.width = "900px";
  host.style.background = "#ffffff";
  host.style.color = "#111827";
  host.style.fontFamily =
    '"CodexNotoSansMyanmar", "Noto Sans Myanmar", "Myanmar Text", "Myanmar MN", "Myanmar Sangam MN", sans-serif';
  host.innerHTML = `
    <style>
      @font-face {
        font-family: "CodexNotoSansMyanmar";
        src: url("/fonts/NotoSansMyanmar-Regular.ttf") format("truetype");
        font-weight: 400;
        font-style: normal;
      }
      .pdf-report-root, .pdf-report-root * {
        font-family: "CodexNotoSansMyanmar", "Noto Sans Myanmar", "Myanmar Text", "Myanmar MN", "Myanmar Sangam MN", sans-serif;
      }
    </style>
    <div class="pdf-report-root">${html}</div>
  `;
  document.body.appendChild(host);

  await document.fonts?.load('400 16px "CodexNotoSansMyanmar"');
  await document.fonts?.ready;
  const canvas = await html2canvas(host, {
    backgroundColor: "#ffffff",
    scale: 2,
    useCORS: true,
  });
  document.body.removeChild(host);

  const pageWidth = doc.internal.pageSize.getWidth
    ? doc.internal.pageSize.getWidth()
    : doc.internal.pageSize.width ?? 210;
  const pageHeight = doc.internal.pageSize.getHeight
    ? doc.internal.pageSize.getHeight()
    : doc.internal.pageSize.height ?? 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const pixelsPerMm = canvas.width / contentWidth;
  let sourceY = 0;
  let remainingHeight = canvas.height;
  let currentY = margin;
  let firstPage = true;

  while (remainingHeight > 0) {
    if (!firstPage) {
      doc.addPage();
      currentY = margin;
    }
    firstPage = false;

    const availableMm = pageHeight - margin - currentY;
    const sliceHeightPx = Math.min(
      remainingHeight,
      Math.max(1, Math.floor(availableMm * pixelsPerMm)),
    );

    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;
    const sliceContext = sliceCanvas.getContext("2d");
    if (!sliceContext) {
      throw new Error("Unable to render Myanmar PDF.");
    }
    sliceContext.drawImage(
      canvas,
      0,
      sourceY,
      canvas.width,
      sliceHeightPx,
      0,
      0,
      canvas.width,
      sliceHeightPx,
    );

    const renderHeightMm = sliceHeightPx / pixelsPerMm;
    doc.addImage(
      sliceCanvas.toDataURL("image/png"),
      "PNG",
      margin,
      currentY,
      contentWidth,
      renderHeightMm,
      undefined,
      "FAST",
    );

    sourceY += sliceHeightPx;
    remainingHeight -= sliceHeightPx;
  }
};

const buildHtmlTable = (headers: string[], rows: string[][]) => `
  <table style="width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px;">
    <thead>
      <tr>
        ${headers
          .map(
            (header) => `<th style="border: 1px solid #d1d5db; background: #eaf2fb; padding: 8px; text-align: left; font-weight: 700;">${escapeHtml(header)}</th>`,
          )
          .join("")}
      </tr>
    </thead>
    <tbody>
      ${rows
        .map(
          (row) => `<tr>${row
            .map(
              (cell) =>
                `<td style="border: 1px solid #d1d5db; padding: 8px; text-align: left;">${escapeHtml(cell)}</td>`,
            )
            .join("")}</tr>`,
        )
        .join("")}
    </tbody>
  </table>
`;

const buildHtmlSection = (title: string, tableHtml: string) => `
  <section style="margin-top: 18px;">
    <h3 style="margin: 0 0 8px; font-size: 18px; font-weight: 700;">${escapeHtml(title)}</h3>
    ${tableHtml}
  </section>
`;

const buildIngredientUsageSummary = (
  usages: InventoryBatchUsage[],
  start: string,
  end: string,
): IngredientUsageSummaryRow[] => {
  const rangeStart = new Date(start);
  rangeStart.setHours(0, 0, 0, 0);
  const rangeEnd = new Date(end);
  rangeEnd.setHours(23, 59, 59, 999);

  const grouped = new Map<
    string,
    { name: string; quantity: number; unit: string; totalCost: number }
  >();

  for (const usage of usages) {
    const createdAt = new Date(usage.created_at);
    if (Number.isNaN(createdAt.getTime()) || createdAt < rangeStart || createdAt > rangeEnd) {
      continue;
    }

    const name = usage.inventoryBatch?.ingredient?.name ?? "-";
    const unit =
      (usage.inventoryBatch?.ingredient as { unit?: string } | undefined)?.unit ?? "";
    const key = `${name}::${unit}`;
    const current = grouped.get(key) ?? { name, quantity: 0, unit, totalCost: 0 };
    current.quantity += Number(usage.quantity) || 0;
    current.totalCost += Number(usage.total_cost) || 0;
    grouped.set(key, current);
  }

  return Array.from(grouped.values())
    .map((row) => ({
      name: row.name,
      quantity: row.quantity,
      unit: row.unit,
      avgUnitCost: row.quantity > 0 ? row.totalCost / row.quantity : 0,
      totalCost: row.totalCost,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

const getStaffConsumptionTotal = (rows: StaffConsumptionReportRow[]) =>
  rows.reduce((sum, row) => sum + row.totalPrice, 0);

const buildStaffConsumptionTable = (
  rows: StaffConsumptionReportRow[],
  labels: Record<string, string>,
  isDaily: boolean,
  pdfFmt: (value: number) => string,
) => {
  const total = getStaffConsumptionTotal(rows);

  if (isDaily) {
    return {
      headers: [labels.item, labels.quantityUsed, labels.unitPrice, labels.totalPrice],
      rows: [
        ...rows.map((row) => [
          row.menuItem,
          String(row.quantity),
          pdfFmt(row.unitPrice),
          pdfFmt(row.totalPrice),
        ]),
        [labels.totalStaffCost, "", "", pdfFmt(total)],
      ],
    };
  }

  return {
    headers: [labels.date, labels.item, labels.quantityUsed, labels.totalPrice],
    rows: [
      ...rows.map((row) => [
        row.date,
        row.menuItem,
        String(row.quantity),
        pdfFmt(row.totalPrice),
      ]),
      ["", labels.totalStaffCost, "", pdfFmt(total)],
    ],
  };
};

export function ReportsPage() {
  const [period, setPeriod] = useState<ReportPeriod>("today");
  const [startDate, setStartDate] = useState(() => toLocalDateInputValue(new Date()));
  const [endDate, setEndDate] = useState(() => toLocalDateInputValue(new Date()));
  const [hourlyDate, setHourlyDate] = useState(() => toLocalDateInputValue(new Date()));
  const [trendItemId, setTrendItemId] = useState("all");
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [topItems, setTopItems] = useState<TopItemReport[]>([]);
  const [salesTrend, setSalesTrend] = useState<SalesTrendPoint[]>([]);
  const [hourlySales, setHourlySales] = useState<HourlySalesPoint[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [dailyUsage, setDailyUsage] = useState<DailyUsageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportLanguage, setExportLanguage] = useState<ExportLanguage>("EN");

  const getDateRange = useCallback((selectedPeriod: ReportPeriod) => {
    const today = new Date();
    const end = toLocalDateInputValue(today);

    if (selectedPeriod === "today") return { start: end, end };

    if (selectedPeriod === "weekly") {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      return { start: toLocalDateInputValue(start), end };
    }

    if (selectedPeriod === "monthly") {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      return { start: toLocalDateInputValue(start), end };
    }

    if (selectedPeriod === "yearly") {
      const start = new Date(today.getFullYear(), 0, 1);
      return { start: toLocalDateInputValue(start), end };
    }

    return { start: startDate, end: endDate };
  }, [endDate, startDate]);

  const loadMenuItems = useCallback(async () => {
    try {
      const data = await listMenuAdmin();
      setMenuItems(Array.isArray(data) ? data : []);
    } catch {
      setMenuItems([]);
    }
  }, []);

  const loadReports = useCallback(async (selectedPeriod: ReportPeriod) => {
    setLoading(true);
    const range = getDateRange(selectedPeriod);
    const hourlyTarget = selectedPeriod === "custom" ? hourlyDate : range.end;

    if (selectedPeriod !== "custom") {
      setStartDate(range.start);
      setEndDate(range.end);
      setHourlyDate(range.end);
    }

    const itemParam = trendItemId === "all" ? undefined : trendItemId;

    const today = toLocalDateInputValue(new Date());

    try {
      const [summaryData, items, trend, hourly, usage] = await Promise.all([
        getReportSummary(range.start, range.end),
        getTopItems(range.start, range.end),
        getSalesTrend({ start: range.start, end: range.end, itemId: itemParam }),
        getHourlySales(hourlyTarget),
        getDailyUsage(today),
      ]);
      setSummary(summaryData ?? null);
      setTopItems(items ?? []);
      setSalesTrend(trend ?? []);
      setHourlySales(hourly ?? []);
      setDailyUsage(usage ?? []);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to load report data"));
      setSummary(null);
      setTopItems([]);
      setSalesTrend([]);
      setHourlySales([]);
      setDailyUsage([]);
    } finally {
      setLoading(false);
    }
  }, [getDateRange, hourlyDate, trendItemId]);

  const loadHourlyOnly = async (dateValue: string) => {
    try {
      const hourly = await getHourlySales(dateValue);
      setHourlySales(hourly ?? []);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to load hourly sales"));
      setHourlySales([]);
    }
  };

  const loadTrendOnly = useCallback(async () => {
    const range = getDateRange(period);
    const itemParam = trendItemId === "all" ? undefined : trendItemId;
    try {
      const trend = await getSalesTrend({
        start: range.start,
        end: range.end,
        itemId: itemParam,
      });
      setSalesTrend(trend ?? []);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to load sales trend"));
      setSalesTrend([]);
    }
  }, [getDateRange, period, trendItemId]);

  useEffect(() => {
    loadMenuItems();
  }, [loadMenuItems]);

  useEffect(() => {
    loadReports(period);
  }, [loadReports, period]);

  useEffect(() => {
    if (!loading) {
      loadTrendOnly();
    }
  }, [loadTrendOnly, loading]);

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

  const pdfFmt = (n: number) =>
    `THB ${n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
      const emphasize = (text: string) =>
        exportLanguage === "EN"
          ? ({ content: text, styles: { fontStyle: "bold" as const } })
          : text;
      const isDaily = period === "today";
      const [expDetail, dailyBreakdown, batchUsages, staffConsumption] = await Promise.all([
        getExpensesDetail(startDate, endDate),
        isDaily ? Promise.resolve([]) : getDailySalesBreakdown(startDate, endDate),
        listInventoryBatchUsages(),
        getStaffConsumptionReport(startDate, endDate),
      ]);
      const staffConsumptionRows = staffConsumption ?? [];
      const staffConsumptionTable = buildStaffConsumptionTable(
        staffConsumptionRows,
        labels,
        isDaily,
        pdfFmt,
      );

      const ingredientUsageRows = buildIngredientUsageSummary(
        batchUsages ?? [],
        startDate,
        endDate,
      );
      const ingredientUsageCount = ingredientUsageRows.length;
      const ingredientUsageGrandTotal = ingredientUsageRows.reduce(
        (sum, row) => sum + row.totalCost,
        0,
      );

      const doc = new jsPDF() as PdfFontDoc;
      const invTotal =
        ingredientUsageGrandTotal > 0
          ? ingredientUsageGrandTotal
          : expDetail.inventory.reduce((s, e) => s + e.amount, 0);
      const otherTotal = expDetail.other.reduce((s, e) => s + e.amount, 0);

      if (exportLanguage === "MM") {
        const grossProfit = summary!.revenue - invTotal;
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
                  [labels.totalIncome, pdfFmt(summary!.revenue)],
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
          doc as any,
          `<main style="padding: 18px 20px; background: #ffffff;">${htmlSections.join("")}</main>`,
        );

        const filename = isDaily
          ? `report_daily_${startDate}.pdf`
          : `report_${startDate}_to_${endDate}.pdf`;
        const result = await downloadReportPdf(doc as any, filename);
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
          ...extraCosts.filter((e) => e.label.trim() && parseAmt(e.amount) > 0).map((e) => [e.label.trim(), pdfFmt(parseAmt(e.amount))] as [string, string]),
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

        htmlSections.push(buildHtmlSection(labels.sale, buildHtmlTable([labels.summary, labels.value], [
          [labels.revenue, pdfFmt(summary!.revenue)],
          [labels.expenses, pdfFmt(summary!.expenses)],
          [labels.profit, pdfFmt(summary!.profit)],
          [labels.totalOrders, String(summary!.total_orders)],
          [labels.avgOrderValue, pdfFmt(summary!.avg_order_value)],
          [labels.cashSales, pdfFmt(summary!.cash_sales)],
          [labels.promptPaySales, pdfFmt(summary!.bank_sales)],
        ])));

        if (topItems.length > 0) {
          htmlSections.push(buildHtmlSection(labels.topSellingItems, buildHtmlTable([labels.rank, labels.item, labels.qtySold, labels.revenue], topItems.map((item) => [String(item.rank), item.product, String(item.units_sold), pdfFmt(item.revenue)]))));
        }

        if (!isDaily) {
          const activeDays = dailyBreakdown.filter((d) => d.total > 0);
          const grandCash = dailyBreakdown.reduce((s, d) => s + d.cash, 0);
          const grandBank = dailyBreakdown.reduce((s, d) => s + d.bank, 0);
          const grandTotal = grandCash + grandBank;
          htmlSections.push(buildHtmlSection(labels.saleSummary, buildHtmlTable([labels.date, labels.cashSales, labels.promptPaySales, labels.totalIncome], [
            ...activeDays.map((d) => [d.date, pdfFmt(d.cash), pdfFmt(d.bank), pdfFmt(d.total)]),
            [labels.total, pdfFmt(grandCash), pdfFmt(grandBank), pdfFmt(grandTotal)],
          ])));
        }

        if (ingredientUsageRows.length > 0) {
          htmlSections.push(buildHtmlSection(labels.ingredientUsageSummary, buildHtmlTable([labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost], [
            ...ingredientUsageRows.map((row) => [row.name, formatUsageQuantity(row.quantity, row.unit), pdfFmt(row.avgUnitCost), pdfFmt(row.totalCost)]),
            [labels.totalIngredientsUsed, String(ingredientUsageCount), "", ""],
            [labels.grandTotalUsageCost, "", "", pdfFmt(ingredientUsageGrandTotal)],
          ])));
        }

        if (staffConsumptionRows.length > 0) {
          htmlSections.push(buildHtmlSection(
            labels.staffConsumption,
            buildHtmlTable(staffConsumptionTable.headers, staffConsumptionTable.rows),
          ));
        }

        htmlSections.push(buildHtmlSection(labels.expenseBreakdown, buildHtmlTable([labels.item, labels.amount], [
          [labels.ingredientUsageCost, pdfFmt(invTotal)],
          [labels.otherExpenses, pdfFmt(otherTotal)],
          [labels.total, pdfFmt(invTotal + otherTotal)],
        ])));

        htmlSections.push(buildHtmlSection(labels.otherExpenses, buildHtmlTable(isDaily ? [labels.name, labels.amount] : [labels.date, labels.name, labels.amount], [
          ...(isDaily ? expDetail.other.map((e) => [e.name, pdfFmt(e.amount)]) : expDetail.other.map((e) => [e.date, e.name, pdfFmt(e.amount)])),
          ...(isDaily ? [[labels.total, pdfFmt(otherTotal)]] : [["", labels.total, pdfFmt(otherTotal)]]),
        ])));

        if (!isDaily) {
          htmlSections.push(buildHtmlSection(labels.profitSummary, buildHtmlTable([labels.item, labels.amount], [
            [labels.totalIncome, pdfFmt(summary!.revenue)],
            [labels.ingredientUsageCost, pdfFmt(invTotal)],
            [labels.grossProfit, pdfFmt(summary!.revenue - invTotal)],
            ...opRows,
            [labels.totalOperationCost, pdfFmt(totalOpCost)],
            [labels.operationProfit, pdfFmt(summary!.revenue - invTotal - totalOpCost)],
          ])));
        }

        await renderHtmlReportToPdf(doc as any, `<main style="padding: 18px 20px; background: #ffffff;">${htmlSections.join("")}</main>`);
        const filename = isDaily ? `report_daily_${startDate}.pdf` : `report_${startDate}_to_${endDate}.pdf`;
        const result = await downloadReportPdf(doc as any, filename);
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
            [labels.expenses, pdfFmt(summary!.expenses)],
            [labels.profit, pdfFmt(summary!.profit)],
            [labels.totalOrders, String(summary!.total_orders)],
            [labels.avgOrderValue, pdfFmt(summary!.avg_order_value)],
            [labels.cashSales, pdfFmt(summary!.cash_sales)],
            [labels.promptPaySales, pdfFmt(summary!.bank_sales)],
          ],
        });
        y = (doc as any).lastAutoTable.finalY + 8;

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
          y = (doc as any).lastAutoTable.finalY + 8;
        }

        if (ingredientUsageRows.length > 0) {
          y = pdfSection(doc, labels.ingredientUsageSummary, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost]],
            body: ingredientUsageRows.map((row) => [
              row.name,
              formatUsageQuantity(row.quantity, row.unit),
              pdfFmt(row.avgUnitCost),
              pdfFmt(row.totalCost),
            ]),
          });
          y = (doc as any).lastAutoTable.finalY + 8;
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.summary, labels.value]],
            body: [
              [labels.totalIngredientsUsed, String(ingredientUsageCount)],
              [labels.grandTotalUsageCost, pdfFmt(ingredientUsageGrandTotal)],
            ],
          });
          y = (doc as any).lastAutoTable.finalY + 8;
        }

        if (staffConsumptionRows.length > 0) {
          y = pdfSection(doc, labels.staffConsumption, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [staffConsumptionTable.headers],
            body: staffConsumptionTable.rows,
          });
          y = (doc as any).lastAutoTable.finalY + 8;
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
        y = (doc as any).lastAutoTable.finalY + 8;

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
        y = (doc as any).lastAutoTable.finalY + 8;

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
        y = (doc as any).lastAutoTable.finalY + 8;

        if (ingredientUsageRows.length > 0) {
          y = pdfSection(doc, labels.ingredientUsageSummary, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.ingredient, labels.quantityUsed, labels.avgUnitCost, labels.totalUsageCost]],
            body: ingredientUsageRows.map((row) => [
              row.name,
              formatUsageQuantity(row.quantity, row.unit),
              pdfFmt(row.avgUnitCost),
              pdfFmt(row.totalCost),
            ]),
          });
          y = (doc as any).lastAutoTable.finalY + 8;
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [[labels.summary, labels.value]],
            body: [
              [labels.totalIngredientsUsed, String(ingredientUsageCount)],
              [labels.grandTotalUsageCost, pdfFmt(ingredientUsageGrandTotal)],
            ],
          });
          y = (doc as any).lastAutoTable.finalY + 8;
        }

        if (staffConsumptionRows.length > 0) {
          y = pdfSection(doc, labels.staffConsumption, y, pdfFont, exportLanguage);
          autoTable(doc, {
            ...tableOpts,
            startY: y,
            head: [staffConsumptionTable.headers],
            body: staffConsumptionTable.rows,
          });
          y = (doc as any).lastAutoTable.finalY + 8;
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
        y = (doc as any).lastAutoTable.finalY + 8;

        // ── Profit Summary ───────────────────────────────────────────────
        const grossProfit = summary!.revenue - invTotal;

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
            [labels.totalIncome, pdfFmt(summary!.revenue)],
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
      const result = await downloadReportPdf(doc as any, filename);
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
            onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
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
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
              <span className="text-sm text-muted-foreground">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
              <button
                onClick={() => loadReports("custom")}
                className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
              >
                Apply
              </button>
            </>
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
            disabled={!summary || exporting}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exporting ? "Generating..." : "Export PDF"}
          </button>
        </div>
      </div>

      {/* Summary cards */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : !summary ? (
        <EmptyState
          title="No data for this period"
          description="There are no completed orders in the selected date range."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Revenue</p>
              <Tooltip text="Total income collected from all paid orders in the selected period.">
                <TrendingUp className="h-4 w-4 text-blue-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.revenue)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Total paid orders</p>
          </div>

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
              <p className="text-sm text-muted-foreground">Profit</p>
              {summary.profit < 0
                ? <Tooltip text="Net loss for the period. Revenue is lower than total expenses.">
                    <TrendingDown className="h-4 w-4 text-destructive" />
                  </Tooltip>
                : <Tooltip text="Net profit for the period. Calculated as revenue minus total expenses.">
                    <TrendingUp className="h-4 w-4 text-green-500" />
                  </Tooltip>
              }
            </div>
            <p className={`mt-2 text-2xl font-semibold ${summary.profit < 0 ? "text-destructive" : "text-success"}`}>
              {formatCurrency(summary.profit)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Revenue minus expenses</p>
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
            <p className="mt-1 text-xs text-muted-foreground">{summary.cash_percentage}% of revenue</p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">PromptPay Sales</p>
              <Tooltip text="Revenue collected via PromptPay (bank transfer / QR payment) in the selected period.">
                <Smartphone className="h-4 w-4 text-indigo-500" />
              </Tooltip>
            </div>
            <p className="mt-2 text-2xl font-semibold">{formatCurrency(summary.bank_sales)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{summary.bank_percentage}% of revenue</p>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 shadow-sm sm:col-span-2 md:col-span-3 lg:col-span-2">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Today's Ingredient Usage</p>
              <Tooltip text="Total amount of each ingredient consumed today from inventory, recorded via manual use entries.">
                <Package className="h-4 w-4 text-amber-500" />
              </Tooltip>
            </div>
            {dailyUsage.length === 0 ? (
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

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Sales Trend */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h4>Sales Trend</h4>
            <select
              value={trendItemId}
              onChange={(e) => setTrendItemId(e.target.value)}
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
          {salesTrend.length === 0 ? (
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
                <YAxis tickFormatter={(v) => formatCurrency(Number(v))} width={72} tick={{ fontSize: 11 }} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent formatter={(v) => formatCurrency(Number(v))} />
                  }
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
                value={hourlyDate}
                onChange={(e) => {
                  setHourlyDate(e.target.value);
                  loadHourlyOnly(e.target.value);
                }}
                className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
              />
            </div>
          </div>
          {hourlySales.length === 0 ? (
            <EmptyState
              title="No hourly data"
              description="Hourly sales will appear after orders are completed."
            />
          ) : (
            <ChartContainer config={hourlySalesConfig} className="h-64 w-full">
              <BarChart data={hourlySales} margin={{ left: 8, right: 16 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="hour" tickMargin={8} tick={{ fontSize: 10 }} />
                <YAxis tickFormatter={(v) => formatCurrency(Number(v))} width={72} tick={{ fontSize: 11 }} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent formatter={(v) => formatCurrency(Number(v))} />
                  }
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

        {topItems.length === 0 ? (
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
              {([
                { key: "salary" as const,   label: "Salary" },
                { key: "rental" as const,   label: "Rental Cost" },
                { key: "water" as const,    label: "Water Bill" },
                { key: "electric" as const, label: "Electric Bill" },
              ]).map(({ key, label }) => (
                <div key={key} className="flex items-center gap-3">
                  <label className="w-36 shrink-0 text-sm text-muted-foreground">{label}</label>
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">THB</span>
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
                        prev.map((r, idx) => idx === i ? { ...r, label: e.target.value } : r)
                      )
                    }
                    className="w-36 shrink-0 rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">THB</span>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={row.amount}
                      onChange={(e) =>
                        setExtraCosts((prev) =>
                          prev.map((r, idx) => idx === i ? { ...r, amount: e.target.value } : r)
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
