import type { StaffConsumptionReportRow } from "../../../types/domain";

export type ExportLanguage = "EN" | "MM";

export const formatUsageQuantity = (quantity: number, unit: string) =>
  `${quantity.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(quantity) ? 0 : 2,
    maximumFractionDigits: 2,
  })}${unit ? ` ${unit}` : ""}`;

export const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

export const REPORT_LABELS: Record<ExportLanguage, Record<string, string>> = {
  EN: {
    report: "Report",
    date: "Date",
    period: "Period",
    sale: "Sale",
    saleSummary: "Sale Summary",
    revenue: "Gross sales",
    refunds: "Refunds",
    netSales: "Net sales",
    retailSales: "Retail net sales",
    retailCost: "Estimated retail COGS (known costs)",
    retailGross: "Estimated retail gross profit",
    unpriced: "Units missing cost",
    expenses: "Expenses",
    profit: "Profit",
    totalOrders: "Total Orders",
    avgOrderValue: "Avg Order Value",
    cashSales: "Cash Sales",
    promptPaySales: "PromptPay / Card",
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
    revenue: "စုစုပေါင်း ရောင်းရငွေ",
    refunds: "ပြန်အမ်းငွေ",
    netSales: "အသားတင် ရောင်းရငွေ",
    retailSales: "လက်လီ အသားတင်ရောင်းရငွေ",
    retailCost: "ခန့်မှန်း လက်လီရောင်းကုန်တန်ဖိုး",
    retailGross: "ခန့်မှန်း လက်လီအကြမ်းအမြတ်",
    unpriced: "ကုန်ကျစရိတ်မသိသော အရေအတွက်",
    expenses: "ကုန်ကျစရိတ်",
    profit: "အမြတ်",
    totalOrders: "အော်ဒါ အရေအတွက်",
    avgOrderValue: "ပျမ်းမျှ အော်ဒါတန်ဖိုး",
    cashSales: "ငွေသား ရောင်းအား",
    promptPaySales: "PromptPay / Card ရောင်းအား",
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

export const buildHtmlTable = (headers: string[], rows: string[][]) => `
  <table style="width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px;">
    <thead>
      <tr>
        ${headers
          .map(
            (header) =>
              `<th style="border: 1px solid #d1d5db; background: #eaf2fb; padding: 8px; text-align: left; font-weight: 700;">${escapeHtml(header)}</th>`,
          )
          .join("")}
      </tr>
    </thead>
    <tbody>
      ${rows
        .map(
          (row) =>
            `<tr>${row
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

export const buildHtmlSection = (title: string, tableHtml: string) => `
  <section style="margin-top: 18px;">
    <h3 style="margin: 0 0 8px; font-size: 18px; font-weight: 700;">${escapeHtml(title)}</h3>
    ${tableHtml}
  </section>
`;

const getStaffConsumptionTotal = (rows: StaffConsumptionReportRow[]) =>
  rows.reduce((sum, row) => sum + row.totalPrice, 0);

export const buildStaffConsumptionTable = (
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
      ...rows.map((row) => [row.date, row.menuItem, String(row.quantity), pdfFmt(row.totalPrice)]),
      ["", labels.totalStaffCost, "", pdfFmt(total)],
    ],
  };
};
