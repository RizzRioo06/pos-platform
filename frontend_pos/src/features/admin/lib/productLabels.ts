import JsBarcode from "jsbarcode";
import type { MenuItem } from "../../../types/domain";
import { formatReportAmount } from "../../../utils/format";
import type { LabelMedia } from "../../../utils/nativeDocumentPrinter";
import { escapeHtml } from "./reportTables";

// All physical dimensions are millimetres. The A4 grid is centred on the sheet.
export const labelMedia = {
  labelsA4: {
    title: "A4 · 24 labels (63.5 × 33.9 mm)",
    paperWidth: 210,
    paperHeight: 297,
    width: 63.5,
    height: 33.9,
    columns: 3,
    rows: 8,
    gap: 2.5,
  },
  label50: {
    title: "Roll · 50 × 30 mm",
    paperWidth: 50,
    paperHeight: 30,
    width: 50,
    height: 30,
    columns: 1,
    rows: 1,
    gap: 0,
  },
  label70: {
    title: "Roll · 70 × 40 mm",
    paperWidth: 70,
    paperHeight: 40,
    width: 70,
    height: 40,
    columns: 1,
    rows: 1,
    gap: 0,
  },
} as const satisfies Record<LabelMedia, object>;
export const maxLabels = 500;
export interface LabelOptions {
  media: LabelMedia;
  first: number;
  source: "auto" | "barcode" | "sku";
  language: "nameEn" | "nameMy" | "nameTh";
  price: boolean;
  sku: boolean;
  demo: boolean;
}
export interface LabelRow {
  item: MenuItem;
  code: string;
  copies: string;
  issue: string;
  html: string;
}
export const perPage = (media: LabelMedia) => labelMedia[media].columns * labelMedia[media].rows;

export function barcodeSymbol(value: string, width: number, height: number) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/.test(value)) throw Error("Unsupported scan code.");
  const target: { encodings?: { data: string }[] } = {};
  JsBarcode(target, value, { format: "CODE128", displayValue: false });
  const bits = target.encodings?.map((part) => part.data).join("");
  if (!bits || !/^[01]+$/.test(bits)) throw Error("Unable to encode this value.");
  // Reserve ten white modules on each side. Keep at least two printer dots
  // per narrow bar on an 8 dots/mm label printer. Never shrink a dense code to fit.
  const modules = bits.length + 20;
  const dots = Math.min(4, Math.floor((8 * width) / modules));
  if (dots < 2)
    throw Error("Code too long for this label. Choose a wider format or a shorter scan code.");
  const path = Array.from(
    bits.matchAll(/1+/g),
    (run) => "M" + (run.index + 10) + " 0h" + run[0].length + "v1h-" + run[0].length + "Z",
  ).join("");
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    (modules * dots) / 8 +
    'mm" height="' +
    height +
    'mm" viewBox="0 0 ' +
    modules +
    ' 1" preserveAspectRatio="none" shape-rendering="crispEdges"><path fill="black" d="' +
    path +
    '"/></svg>'
  );
}

function label(item: MenuItem, code: string, options: LabelOptions) {
  const { width, height } = labelMedia[options.media];
  const name = item[options.language]?.trim() || item.nameEn;
  const extra = options.sku && item.sku && code !== item.sku ? item.sku : "";
  const detail = [options.demo ? "DEMO" : "", extra].filter(Boolean).join(" · ");
  const price = options.price ? formatReportAmount(Number(item.price)) : "";
  const symbol = barcodeSymbol(code, width - 4, height - 19);
  const textSize = Math.min(3.1, (width - 4) / (code.length * 0.64));
  return (
    "<article><header>" +
    escapeHtml(name) +
    '</header><div class="meta"><span class="' +
    (detail.length > 15 ? "compact" : "") +
    '">' +
    escapeHtml(detail) +
    "</span><b>" +
    escapeHtml(price) +
    "</b></div>" +
    symbol +
    '<div class="code" style="font-size:' +
    textSize +
    'mm">' +
    escapeHtml(code) +
    "</div></article>"
  );
}

export function labelRows(
  items: MenuItem[],
  counts: Record<string, string>,
  options: LabelOptions,
): LabelRow[] {
  return items.map((item) => {
    const code =
      (options.source === "auto" ? item.barcode || item.sku : item[options.source]) ?? "";
    const copies = counts[item.id] ?? "1";
    const row = { item, code, copies, issue: "", html: "" };
    if (!/^\d+$/.test(copies) || Number(copies) > maxLabels)
      row.issue = "Enter a whole quantity from 0 to " + maxLabels + ".";
    else if (Number(copies) === 0) return row;
    else if (item.isActive === false) row.issue = "Archived item.";
    else if (!code)
      row.issue =
        options.source === "sku"
          ? "Missing SKU."
          : "Missing code. Generate a barcode or choose a different source.";
    else
      try {
        row.html = label(item, code, options);
      } catch (error) {
        row.issue = error instanceof Error ? error.message : "Unable to encode this value.";
      }
    return row;
  });
}

export function labelSummary(rows: LabelRow[], options: LabelOptions) {
  const total = rows.reduce((sum, r) => sum + Number(r.copies), 0);
  const capacity = perPage(options.media);
  const invalid = rows.filter((r) => r.issue).length;
  const issue = invalid
    ? invalid +
      (invalid === 1 ? " item needs" : " items need") +
      " review. Check the quantities and scan codes."
    : !Number.isInteger(options.first) || options.first < 1 || options.first > capacity
      ? "Choose a valid starting position."
      : !total || total > maxLabels
        ? "Print between 1 and " + maxLabels + " labels per job."
        : "";
  return { issue, total, pages: Math.ceil((total + options.first - 1) / capacity) };
}

function layout(options: LabelOptions, preview: boolean) {
  const { width, height, paperWidth, paperHeight, columns, rows, gap } = labelMedia[options.media];
  const left = (paperWidth - columns * width - (columns - 1) * gap) / 2;
  const top = (paperHeight - rows * height) / 2;
  return (
    `<!doctype html><html><head><meta charset="utf-8"><title>Product labels</title><style>
  @page{size:${paperWidth}mm ${paperHeight}mm;margin:0}
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:white;color:black;font-family:Arial,sans-serif}
  section{position:relative;page-break-after:always;break-after:page;width:${paperWidth - 0.2}mm;height:${paperHeight - 0.2}mm;overflow:hidden}
  section:last-child{page-break-after:auto;break-after:auto}
  .grid{position:absolute;left:${left}mm;top:${top}mm}
  article{width:${width}mm;height:${height}mm;padding:1.4mm 2mm;overflow:hidden;text-align:center;break-inside:avoid}
  header{font-size:3.2mm;line-height:3.8mm;height:7.6mm;overflow:hidden;overflow-wrap:anywhere;font-weight:bold;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
  .meta{display:flex;align-items:center;justify-content:space-between;gap:1mm;font-size:2.8mm;line-height:4.4mm;height:4.4mm;white-space:nowrap}
  span{overflow:hidden;text-overflow:ellipsis}.compact{font-size:2.3mm}b{flex:none}
  svg{display:block;margin:auto}.code{font-family:monospace;line-height:4mm;white-space:nowrap}
  </style></head><body>` + (preview ? "" : '<section><div class="grid">')
  );
}

export function labelPreview(row: LabelRow, options: LabelOptions) {
  return layout(options, true) + row.html + "</body></html>";
}

export function labelDocument(rows: LabelRow[], options: LabelOptions) {
  const { issue } = labelSummary(rows, options);
  if (issue) throw Error(issue);
  const media = labelMedia[options.media];
  const capacity = perPage(options.media);
  const pages: string[] = [];
  let index = options.first - 1;
  for (const row of rows) {
    for (let copy = 0; copy < Number(row.copies); copy++, index++) {
      const slot = index % capacity,
        page = Math.floor(index / capacity);
      const x = (slot % media.columns) * (media.width + media.gap);
      const y = Math.floor(slot / media.columns) * media.height;
      pages[page] =
        (pages[page] ?? "") +
        '<div style="position:absolute;left:' +
        x +
        "mm;top:" +
        y +
        'mm">' +
        row.html +
        "</div>";
    }
  }
  return (
    layout(options, false) +
    pages.join('</div></section><section><div class="grid">') +
    "</div></section></body></html>"
  );
}

// Confirm that the document the operator reviewed still matches this shop.
export function labelsCurrent(rows: LabelRow[], latest: MenuItem[]) {
  const byId = new Map(latest.map((item) => [item.id, item]));
  return rows.every(({ item, copies }) => {
    if (Number(copies) === 0) return true;
    const current = byId.get(item.id);
    return (
      current &&
      current.isActive !== false &&
      !!item.updatedAt &&
      current.updatedAt === item.updatedAt &&
      current.barcode === item.barcode &&
      current.sku === item.sku &&
      Number(current.price) === Number(item.price) &&
      current.nameEn === item.nameEn &&
      current.nameTh === item.nameTh &&
      current.nameMy === item.nameMy
    );
  });
}
