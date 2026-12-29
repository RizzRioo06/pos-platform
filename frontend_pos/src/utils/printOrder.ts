import { LEGACY_BOX_FEE } from "../shared/legacyBoxFee";
import { getReceiptProfile, type ReceiptProfile } from "../api/settingsApi";
import { API_BASE_URL } from "../api/client";
import { shopLogoUrl } from "../shared/shopProfile";
import { deployment } from "../config/runtime";
import type { Order, OrderItem } from "../types/domain";
import { printEscPosBytesViaBluetooth, printEscPosViaBluetooth } from "./bluetoothPrinter";
import { formatDate, formatTime } from "./format";
import { printViaMediumApp } from "./mediumAppPrinter";
import {
  isNativeNetworkPrinterAvailable,
  printEscPosBytesViaNetwork,
  printEscPosViaNetwork,
} from "./networkPrinter";
import { getPrinterSettings, type PrinterPaperSize, type PrinterSettings } from "./printerSettings";
import { printEscPosBytesViaUsb, printEscPosViaUsb } from "./usbPrinter";

const DEFAULT_SHOP_NAME = "Your shop";

const profileText = (value: string | null | undefined) =>
  // ESC/POS profile text must omit control bytes while preserving line feeds.
  // eslint-disable-next-line no-control-regex
  (value || "").replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "");
const profileHeader = (profile?: ReceiptProfile, shopName?: string) =>
  [
    profileText(profile?.name || shopName || DEFAULT_SHOP_NAME),
    ...(profile?.isDemo ? ["DEMO - TEMPORARY DATA", "PAYMENTS ARE SIMULATED"] : []),
    profileText(profile?.receiptHeader),
    profileText(profile?.address),
    profileText(profile?.phone),
    profileText(profile?.email),
    profileText(profile?.websiteUrl),
    profile?.taxId ? `Tax ID: ${profileText(profile.taxId)}` : "",
  ].filter(Boolean);
const profileFooter = (profile?: ReceiptProfile, fallback = "Thank you") =>
  profileText(profile?.receiptFooter || fallback);
const profileTextLines = (values: string[], paperSize: PrinterPaperSize) =>
  values.flatMap((value) =>
    value.split("\n").flatMap((line) => {
      const width = paperSize === "58mm" ? 32 : 42;
      const characters = Array.from(line);
      const rows = [];
      for (let i = 0; i < characters.length; i += width)
        rows.push(
          " ".repeat(Math.max(0, Math.floor((width - characters.slice(i, i + width).length) / 2))) +
            characters.slice(i, i + width).join(""),
        );
      return rows;
    }),
  );
const profileHtml = (profile: ReceiptProfile) => {
  const logo = shopLogoUrl(profile.logoUrl, API_BASE_URL);
  return `${logo ? `<img src="${escapeHtml(logo)}" alt="" style="display:block;max-width:100%;height:18mm;object-fit:contain;margin:0 auto 2mm" />` : ""}${profileHeader(
    profile,
  )
    .map(
      (line, index) =>
        `<div class="${index ? "shop-subtitle" : "shop"}" style="white-space:pre-line;overflow-wrap:anywhere">${escapeHtml(line)}</div>`,
    )
    .join("")}`;
};

interface BrowserPrintLayout {
  pageWidth: string;
  contentWidth: string;
}

const getBrowserPrintLayout = (paperSize: PrinterPaperSize): BrowserPrintLayout =>
  paperSize === "58mm"
    ? {
        pageWidth: "58mm",
        contentWidth: "50mm",
      }
    : {
        pageWidth: "80mm",
        contentWidth: "72mm",
      };

const getActivePrinterSettings = () => {
  return getPrinterSettings();
};

const renderPrintScript = (pageWidth: string, autoPrint: boolean) => `
  window.onload = () => {
    for (const image of Array.from(document.images)) {
      if (!image.naturalWidth) image.remove();
    }
    const slip = document.querySelector("main");
    const slipHeightPx = slip ? slip.getBoundingClientRect().height : document.body.scrollHeight;
    const heightMm = Math.ceil(slipHeightPx * 25.4 / 96) + 6;
    const style = document.createElement("style");
    style.textContent = "@page { margin: 0; size: ${pageWidth} " + heightMm + "mm; }";
    document.head.appendChild(style);
    ${
      autoPrint
        ? `setTimeout(() => {
            window.print();
            window.close();
          }, 50);`
        : ""
    }
  };
`;

const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const getName = (
  value?: {
    name?: string;
    nameEn?: string;
    nameMy?: string;
    nameTh?: string;
  } | null,
) => value?.nameEn || value?.name || value?.nameMy || value?.nameTh || "";

const getItemName = (item: OrderItem) =>
  getName(item.menuItem) || item.manualName || getName(item) || "Menu item";

const isKitchenPrintableItem = (item: OrderItem) =>
  item.status !== "CANCELLED" &&
  Boolean(item.menuItemId || item.menuItem || item.manualPrintToKitchen);

const getKitchenPrintableItems = (order: Order) =>
  (order.items ?? []).filter(isKitchenPrintableItem);

const hasKitchenPrintableItems = (orders: Order[]) =>
  orders.some((order) => getKitchenPrintableItems(order).length > 0);

const getMyanmarName = (
  value?: { name?: string; nameEn?: string; nameMy?: string; nameTh?: string } | null,
) => value?.nameMy || getName(value);

const getMyanmarItemName = (item: OrderItem) =>
  getMyanmarName(item.menuItem) || getMyanmarName(item) || getItemName(item);

const getKitchenModifierLines = (item: OrderItem, myanmar = false) => {
  const lines =
    item.modifiers
      ?.map((entry) => {
        const optionName = myanmar
          ? getMyanmarName(entry.modifierOption)
          : getName(entry.modifierOption);
        const groupName = myanmar
          ? getMyanmarName(entry.modifierOption?.modifierGroup)
          : getName(entry.modifierOption?.modifierGroup);
        if (!optionName) return "";
        return groupName ? `${groupName}: ${optionName}` : optionName;
      })
      .filter(Boolean) ?? [];

  if (lines.length > 0) {
    return [...new Set(lines)];
  }

  const legacyOptions = item.options?.trim();
  return legacyOptions ? [legacyOptions] : [];
};

const getItemAddOns = (item: OrderItem, myanmar = false) =>
  item.addOns
    ?.map((entry) => ({
      name: myanmar ? getMyanmarName(entry.addOn) : getName(entry.addOn),
      price: getAddOnPrice(entry),
    }))
    .filter((entry) => entry.name) ?? [];

const getKitchenItemTitle = (item: OrderItem, myanmar = false) => {
  const name = myanmar ? getMyanmarItemName(item) : getItemName(item);
  return `${item.quantity}x ${name}`;
};

const getKitchenSelectionLines = (item: OrderItem, myanmar = false) => [
  ...getKitchenModifierLines(item, myanmar).map((line) => `  - ${line}`),
  ...getItemAddOns(item, myanmar).map((entry) => `  + ${entry.name}`),
];

const getOrderLabel = (order: Order) => order.orderNumber || order.code || order.id.slice(0, 8);

const getOrderNote = (order?: Order | null) => order?.orderNote?.trim() || "";

const getOrderNoteLines = (orders: Order[]) =>
  orders
    .map((order) => ({
      label: getOrderLabel(order),
      note: getOrderNote(order),
    }))
    .filter((entry) => entry.note);

const getDeliveryLabel = (order: Order) =>
  order.orderType === "DELIVERY" && order.deliverySessionCode
    ? order.deliverySessionCode
    : getOrderLabel(order);

const getTableLabel = (order: Order) =>
  order.orderType === "DELIVERY"
    ? `Delivery ${getDeliveryLabel(order)}`
    : order.table?.name ||
      order.tableName ||
      (order.tableNumber ? `Table ${order.tableNumber}` : "") ||
      order.customerName ||
      order.orderType ||
      "Walk-in";

const renderItems = (items: OrderItem[], myanmar: boolean) =>
  items
    .map((item) => {
      const selections = getKitchenSelectionLines(item, myanmar);
      const note = item.customerNote?.trim();

      return `
        <div class="item">
          <div class="item-main">
            <span>${escapeHtml(getKitchenItemTitle(item, myanmar))}</span>
          </div>
          ${selections.map((entry) => `<div class="item-meta">${escapeHtml(entry)}</div>`).join("")}
          ${note ? `<div class="item-note">Note: ${escapeHtml(note)}</div>` : ""}
        </div>
      `;
    })
    .join("");

const getItemUnitPrice = (item: OrderItem) => Number(item.unitPrice || item.menuItem?.price || 0);

const getItemBoxFee = (item: OrderItem, orderType?: string) =>
  Number(
    item.boxFeeTotal ??
      ((orderType === "TAKEAWAY" || orderType === "DELIVERY") && item.menuItem?.boxFeeEnabled
        ? (item.menuItem?.boxFee ?? LEGACY_BOX_FEE)
        : 0),
  );

const getAddOnPrice = (entry: NonNullable<OrderItem["addOns"]>[number]) =>
  Number(entry.price ?? entry.addOn?.price ?? 0);

const getModifierPrice = (entry: NonNullable<OrderItem["modifiers"]>[number]) =>
  Number(entry.extraPrice ?? entry.modifierOption?.extraPrice ?? 0);

const getItemModifiers = (item: OrderItem, myanmar = false) =>
  item.modifiers
    ?.map((entry) => ({
      name: myanmar ? getMyanmarName(entry.modifierOption) : getName(entry.modifierOption),
      price: getModifierPrice(entry),
    }))
    .filter((entry) => entry.name) ?? [];

const getReceiptFreeOptions = (item: OrderItem, myanmar = false) => {
  const options = getItemModifiers(item, myanmar)
    .filter((entry) => entry.price <= 0)
    .map((entry) => entry.name);
  const legacyOptions = item.options?.trim();
  if (legacyOptions && options.length === 0) options.push(legacyOptions);
  return options.join(" + ");
};

const getReceiptAdjustments = (item: OrderItem, myanmar = false) => {
  const rows = [
    ...getItemModifiers(item, myanmar).filter((entry) => entry.price > 0),
    ...getItemAddOns(item, myanmar),
  ].map((entry) => ({ name: entry.name, amount: entry.price * Number(item.quantity || 0) }));
  const discount = Number(item.discountAmount);
  if (discount > 0) rows.push({ name: "Discount", amount: -discount });
  return rows;
};

const getActiveReceiptItems = (order: Order) =>
  (order.items ?? []).filter((item) => item.status !== "CANCELLED");
const getPrintableReceiptOrders = (orders: Order[]) =>
  orders
    .filter((order) => order.status !== "CANCELLED")
    .map((order) => ({ ...order, items: getActiveReceiptItems(order) }))
    .filter((order) => (order.items ?? []).length > 0);

const formatPrintAmount = (value: number) =>
  new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const formatReceiptTextRow = (
  label: string,
  amount: string,
  paperSize: PrinterPaperSize,
  preserveUnicode = false,
) => {
  const width = paperSize === "58mm" ? 32 : 42;
  const normalizedLabel = preserveUnicode ? label.trim() : normalizeText(label);
  const normalizedAmount = normalizeText(amount);
  const spaces = Math.max(1, width - normalizedLabel.length - normalizedAmount.length);
  return `${normalizedLabel}${" ".repeat(spaces)}${normalizedAmount}`;
};

let receiptFontPromise: Promise<void> | null = null;
const ensureReceiptFont = () => {
  if (!receiptFontPromise)
    receiptFontPromise = (async () => {
      if (typeof FontFace !== "undefined" && document.fonts) {
        const font = new FontFace("Noto Sans Myanmar", 'url("/fonts/NotoSansMyanmar-Regular.ttf")');
        document.fonts.add(await font.load());
      }
      await document.fonts?.ready;
    })().catch((error) => {
      receiptFontPromise = null;
      throw error;
    });
  return receiptFontPromise;
};

const concatPrintBytes = (chunks: Uint8Array[]) => {
  const output = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
};

const asciiPrintBytes = (text: string) =>
  new Uint8Array(
    Array.from(text.replace(/[^\x20-\x7e\n]/g, ""), (character) => character.charCodeAt(0)),
  );

const wrapCanvasText = (context: CanvasRenderingContext2D, value: string, maxWidth: number) => {
  const lines: string[] = [];
  let line = "";
  for (const character of Array.from(value)) {
    const candidate = line + character;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line.trim());
      line = character.trimStart();
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line.trim());
  return lines.length ? lines : [""];
};

const renderReceiptRasterRow = (
  label: string,
  amount: string,
  paperSize: PrinterPaperSize,
  bold: boolean,
) => {
  const width = paperSize === "58mm" ? 384 : 576;
  const margin = paperSize === "58mm" ? 10 : 14;
  const fontSize = paperSize === "58mm" ? 24 : 29;
  const lineHeight = Math.ceil(fontSize * 1.4);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to render Myanmar receipt item.");

  const font = `${bold ? 700 : 500} ${fontSize}px "Noto Sans Myanmar", "Myanmar Text", sans-serif`;
  context.font = font;
  const amountWidth = context.measureText(amount).width;
  const labelWidth = width - margin * 3 - amountWidth;
  const lines = wrapCanvasText(context, label, labelWidth);
  const height = margin * 2 + lines.length * lineHeight;

  canvas.width = width;
  canvas.height = height;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#000";
  context.font = font;
  context.textBaseline = "top";
  lines.forEach((line, index) => context.fillText(line, margin, margin + index * lineHeight));
  context.textAlign = "right";
  context.fillText(amount, width - margin, margin);

  const image = context.getImageData(0, 0, width, height);
  const widthBytes = Math.ceil(width / 8);
  const chunks: number[] = [];
  for (let startRow = 0; startRow < height; startRow += 120) {
    const bandHeight = Math.min(120, height - startRow);
    chunks.push(
      0x1d,
      0x76,
      0x30,
      0x00,
      widthBytes & 0xff,
      (widthBytes >> 8) & 0xff,
      bandHeight & 0xff,
      (bandHeight >> 8) & 0xff,
    );
    for (let y = startRow; y < startRow + bandHeight; y += 1) {
      for (let byteX = 0; byteX < widthBytes; byteX += 1) {
        let packed = 0;
        for (let bit = 0; bit < 8; bit += 1) {
          const x = byteX * 8 + bit;
          if (x >= width) continue;
          const pixel = (y * width + x) * 4;
          const luminance =
            (image.data[pixel] * 299 + image.data[pixel + 1] * 587 + image.data[pixel + 2] * 114) /
            1000;
          if (luminance < 180) packed |= 0x80 >> bit;
        }
        chunks.push(packed);
      }
    }
    chunks.push(0x0a);
  }
  return new Uint8Array(chunks);
};

const renderReceiptRasterParagraph = (value: string, paperSize: PrinterPaperSize, bold = false) => {
  const width = paperSize === "58mm" ? 384 : 576;
  const margin = paperSize === "58mm" ? 10 : 14;
  const fontSize = paperSize === "58mm" ? 22 : 26;
  const lineHeight = Math.ceil(fontSize * 1.35);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to render Myanmar receipt paragraph.");

  const font = `${bold ? 700 : 500} ${fontSize}px "Noto Sans Myanmar", "Myanmar Text", sans-serif`;
  context.font = font;
  const maxWidth = width - margin * 2;
  const lines = wrapCanvasText(context, value, maxWidth);
  const height = margin * 2 + lines.length * lineHeight;

  canvas.width = width;
  canvas.height = height;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#000";
  context.font = font;
  context.textBaseline = "top";
  lines.forEach((line, index) => context.fillText(line, margin, margin + index * lineHeight));

  const image = context.getImageData(0, 0, width, height);
  const widthBytes = Math.ceil(width / 8);
  const chunks: number[] = [];
  for (let startRow = 0; startRow < height; startRow += 120) {
    const bandHeight = Math.min(120, height - startRow);
    chunks.push(
      0x1d,
      0x76,
      0x30,
      0x00,
      widthBytes & 0xff,
      (widthBytes >> 8) & 0xff,
      bandHeight & 0xff,
      (bandHeight >> 8) & 0xff,
    );
    for (let y = startRow; y < startRow + bandHeight; y += 1) {
      for (let byteX = 0; byteX < widthBytes; byteX += 1) {
        let packed = 0;
        for (let bit = 0; bit < 8; bit += 1) {
          const x = byteX * 8 + bit;
          if (x >= width) continue;
          const pixel = (y * width + x) * 4;
          const luminance =
            (image.data[pixel] * 299 + image.data[pixel + 1] * 587 + image.data[pixel + 2] * 114) /
            1000;
          if (luminance < 180) packed |= 0x80 >> bit;
        }
        chunks.push(packed);
      }
    }
    chunks.push(0x0a);
  }

  return new Uint8Array(chunks);
};

const renderReceiptItems = (orders: Order[], myanmar: boolean) =>
  orders
    .flatMap((order) =>
      getActiveReceiptItems(order).map((item) => {
        const quantity = Number(item.quantity || 0);
        const freeOptions = getReceiptFreeOptions(item, myanmar);
        const paidExtras = getReceiptAdjustments(item, myanmar);
        const itemAmount = getReceiptItemBaseAmount(item, order.orderType);
        return `
          <div class="item">
            <div class="item-main">
              <span>${escapeHtml(item.quantity)}x ${escapeHtml(
                myanmar ? getMyanmarItemName(item) : getItemName(item),
              )}</span>
              <span>${escapeHtml(formatPrintAmount(itemAmount * quantity))}</span>
            </div>
            ${
              freeOptions
                ? `<div class="item-sub">
                    <span>${escapeHtml(freeOptions)}</span>
                    <span>${escapeHtml(formatPrintAmount(0))}</span>
                  </div>`
                : ""
            }
            ${paidExtras
              .map(
                (entry) => `
                  <div class="item-sub">
                    <span>${escapeHtml(entry.name)}</span>
                    <span>${escapeHtml(formatPrintAmount(entry.amount))}</span>
                  </div>
                `,
              )
              .join("")}
          </div>
        `;
      }),
    )
    .join("");

const normalizeText = (value: unknown) =>
  String(value ?? "")
    .replace(/[^\x20-\x7E\n฿]/g, "")
    .trim();

const divider = (paperSize: PrinterPaperSize) => "-".repeat(paperSize === "58mm" ? 32 : 42);

const receiptWidth = (paperSize: PrinterPaperSize) => (paperSize === "58mm" ? 32 : 42);

const centerReceiptText = (text: string, paperSize: PrinterPaperSize) => {
  const normalizedText = normalizeText(text);
  const spaces = Math.max(0, Math.floor((receiptWidth(paperSize) - normalizedText.length) / 2));
  return `${" ".repeat(spaces)}${normalizedText}`;
};

const receiptDivider = (paperSize: PrinterPaperSize, character = "-") =>
  character.repeat(receiptWidth(paperSize));

const isDeliveryReceipt = (orders: Order[]) => orders[0]?.orderType === "DELIVERY";
const isTakeawayReceipt = (orders: Order[]) => orders[0]?.orderType === "TAKEAWAY";

const getDeliveryFeeAmount = (order?: Order) => Number(order?.deliveryFee || 0);
const getReceiptDeliveryFeeAmount = (orders: Order[]) =>
  orders.reduce((sum, order) => sum + getDeliveryFeeAmount(order), 0);
const getOrderCustomerName = (order?: Order) => order?.customerName?.trim() || "-";
const isTakeawayOrder = (order?: Order) => order?.orderType === "TAKEAWAY";
const getReceiptItemBaseAmount = (item: OrderItem, orderType?: string) =>
  getItemUnitPrice(item) + getItemBoxFee(item, orderType);

const getDeliveryReceiptDetails = (order?: Order) => {
  const addressLines: string[] = [];
  const locationNotes: string[] = [];

  for (const line of (order?.deliveryAddress || "").split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    const phoneMatch = trimmedLine.match(/^phone\s*:\s*(.*)$/i);
    if (phoneMatch) continue;

    const locationMatch = trimmedLine.match(/^location\s*:\s*(.*)$/i);
    if (locationMatch) {
      const locationValue = locationMatch[1]?.trim();
      if (locationValue) locationNotes.push(locationValue);
      continue;
    }

    addressLines.push(trimmedLine);
  }

  return {
    address: addressLines.join(", ") || "-",
    locationNote: locationNotes.join(", "),
  };
};

const appendReceiptTextBlock = (lines: string[], label: string, value: string) => {
  const normalizedLines = normalizeText(value)
    .split(/\r?\n|,\s*/)
    .map((line) => line.trim())
    .filter(Boolean);

  lines.push(normalizeText(label));
  for (const line of normalizedLines.length ? normalizedLines : ["-"]) {
    lines.push(normalizeText(line));
  }
};

const receiptMethodLabel = (method: "CASH" | "PROMPTPAY" | "CARD" | "SPLIT") =>
  method === "SPLIT" ? "Split payment" : method === "CARD" ? "Card" : method === "PROMPTPAY" ? "PromptPay" : "Cash";

const buildReceiptTextInfoRows = (
  orders: Order[],
  paidAt: Date,
  paymentMethod: "CASH" | "PROMPTPAY" | "CARD" | "SPLIT",
  paperSize: PrinterPaperSize,
) => {
  const order = orders[0];

  if (isDeliveryReceipt(orders)) {
    const deliveryDetails = getDeliveryReceiptDetails(order);
    const lines = [formatReceiptTextRow("Name", getOrderCustomerName(order), paperSize)];

    appendReceiptTextBlock(lines, "Delivery Address", deliveryDetails.address);
    if (deliveryDetails.locationNote) {
      appendReceiptTextBlock(lines, "Location / Note", deliveryDetails.locationNote);
    }

    lines.push(
      formatReceiptTextRow("Time", formatTime(paidAt), paperSize),
      formatReceiptTextRow(
        "Method",
        receiptMethodLabel(paymentMethod),
        paperSize,
      ),
    );

    return lines;
  }

  return [
    ...(isTakeawayReceipt(orders)
      ? [formatReceiptTextRow("Name", getOrderCustomerName(order), paperSize)]
      : []),
    formatReceiptTextRow("Table", order ? getTableLabel(order) : "Walk-in", paperSize),
    formatReceiptTextRow("Date", formatDate(paidAt), paperSize),
    formatReceiptTextRow("Time", formatTime(paidAt), paperSize),
    formatReceiptTextRow("Method", receiptMethodLabel(paymentMethod), paperSize),
  ];
};

const renderBrowserReceiptInfoRows = (
  orders: Order[],
  paidAt: Date,
  paymentMethod: "CASH" | "PROMPTPAY" | "CARD" | "SPLIT",
) => {
  const order = orders[0];

  if (isDeliveryReceipt(orders)) {
    const deliveryDetails = getDeliveryReceiptDetails(order);

    return `
      <div class="row">
        <span class="label">Name</span>
        <span class="strong">${escapeHtml(getOrderCustomerName(order))}</span>
      </div>
      <div class="stacked-row">
        <span class="label">Delivery Address</span>
        <span class="strong">${escapeHtml(deliveryDetails.address)}</span>
      </div>
      ${
        deliveryDetails.locationNote
          ? `<div class="stacked-row">
              <span class="label">Location / Note</span>
              <span class="strong">${escapeHtml(deliveryDetails.locationNote)}</span>
            </div>`
          : ""
      }
      <div class="row">
        <span class="label">Time</span>
        <span>${escapeHtml(formatTime(paidAt))}</span>
      </div>
      ${
        orders[0]?.orderType === "DELIVERY"
          ? `<div class="row">
              <span class="label">Delivery fee</span>
              <span>${escapeHtml(formatPrintAmount(getReceiptDeliveryFeeAmount(orders)))}</span>
            </div>`
          : ""
      }
      <div class="row">
        <span class="label">Method</span>
        <span>${escapeHtml(receiptMethodLabel(paymentMethod))}</span>
      </div>
    `;
  }

  return `
    ${
      isTakeawayReceipt(orders)
        ? `<div class="row">
            <span class="label">Name</span>
            <span class="strong">${escapeHtml(getOrderCustomerName(order))}</span>
          </div>`
        : ""
    }
    <div class="row">
      <span class="label">Table</span>
      <span class="strong">${escapeHtml(order ? getTableLabel(order) : "Walk-in")}</span>
    </div>
    <div class="row">
      <span class="label">Date</span>
      <span>${escapeHtml(formatDate(paidAt))}</span>
    </div>
    <div class="row">
      <span class="label">Time</span>
      <span>${escapeHtml(formatTime(paidAt))}</span>
    </div>
    <div class="row">
      <span class="label">Method</span>
      <span>${escapeHtml(receiptMethodLabel(paymentMethod))}</span>
    </div>
  `;
};

const buildKitchenTicketText = (
  order: Order,
  _shopName: string,
  paperSize: PrinterPaperSize,
  myanmar: boolean,
): string => {
  const lines = [
    ...(deployment.demoMode ? ["DEMO - TEMPORARY DATA"] : []),
    `Order ID: ${getOrderLabel(order)}`,
    `Table: ${getTableLabel(order)}`,
    ...(isTakeawayOrder(order) ? [`Name: ${getOrderCustomerName(order)}`] : []),
    `Type: ${order.orderType || order.type || "-"}`,
    ...(getOrderNote(order) ? [`Order note: ${getOrderNote(order)}`] : []),
    divider(paperSize),
  ];

  for (const item of getKitchenPrintableItems(order)) {
    lines.push(getKitchenItemTitle(item, myanmar));
    for (const entry of getKitchenSelectionLines(item, myanmar)) {
      lines.push(entry);
    }
    const note = item.customerNote?.trim();
    if (note) lines.push(`  Note: ${note}`);
  }

  lines.push(divider(paperSize));
  return `${lines.join("\n")}\n`;
};

const buildHybridPaymentReceiptBytes = async ({
  orders,
  paymentMethod,
  splitTenders=[],
  receivedAmount,
  shopName,
  receiptProfile,
  paperSize,
}: PaymentReceiptInput & { paperSize: PrinterPaperSize }) => {
  await ensureReceiptFont();
  const paidAt = new Date();
  const total = orders.reduce((sum, order) => sum + getOrderTotal(order), 0);
  const received = (paymentMethod === "CASH" || paymentMethod === "SPLIT") ? (receivedAmount ?? total) : total;
  const change = (paymentMethod === "CASH" || paymentMethod === "SPLIT") ? Math.max(received - total, 0) : 0;
  const tableLabel = orders[0] ? getTableLabel(orders[0]) : "Walk-in";
  const orderLabel = orders.length === 1 ? getOrderLabel(orders[0]) : `${tableLabel} session`;
  const solidDivider = receiptDivider(paperSize, "=");
  const dashedDivider = receiptDivider(paperSize, "-");
  const chunks: Uint8Array[] = [
    new Uint8Array([0x1b, 0x40, 0x1b, 0x74, 0x1e, 0x1b, 0x61, 0x00]),
    ...profileHeader(receiptProfile, shopName).flatMap((line) =>
      line.split("\n").map((row) => renderReceiptRasterParagraph(row, paperSize)),
    ),
    asciiPrintBytes(
      [
        centerReceiptText("PAYMENT RECEIPT", paperSize),
        solidDivider,
        ...buildReceiptTextInfoRows(orders, paidAt, paymentMethod, paperSize),
        dashedDivider,
        formatReceiptTextRow("Order", orderLabel, paperSize),
        "",
      ].join("\n") + "\n",
    ),
  ];

  for (const order of orders) {
    for (const item of getActiveReceiptItems(order)) {
      const quantity = Number(item.quantity || 0);
      chunks.push(
        renderReceiptRasterRow(
          getKitchenItemTitle(item, true),
          formatPrintAmount(getReceiptItemBaseAmount(item, order.orderType) * quantity),
          paperSize,
          true,
        ),
      );
      const freeOptions = getReceiptFreeOptions(item, true);
      if (freeOptions) {
        chunks.push(
          renderReceiptRasterRow(`  ${freeOptions}`, formatPrintAmount(0), paperSize, false),
        );
      }
      for (const extra of getReceiptAdjustments(item, true)) {
        chunks.push(
          renderReceiptRasterRow(
            `  ${extra.name}`,
            formatPrintAmount(extra.amount),
            paperSize,
            false,
          ),
        );
      }
      chunks.push(asciiPrintBytes(`${dashedDivider}\n`));
    }
  }

  chunks.push(
    asciiPrintBytes(
      [
        solidDivider,
        ...(isDeliveryReceipt(orders)
          ? [
              formatReceiptTextRow(
                "Delivery fee",
                formatPrintAmount(getReceiptDeliveryFeeAmount(orders)),
                paperSize,
              ),
            ]
          : []),
        ...receiptShares(splitTenders).map(t=>formatReceiptTextRow(t.label,t.amount,paperSize)),
        formatReceiptTextRow("Total", formatPrintAmount(total), paperSize),
        formatReceiptTextRow("Received", formatPrintAmount(received), paperSize),
        formatReceiptTextRow("Change", formatPrintAmount(change), paperSize),
        solidDivider,

        "",
        "",
        "",
      ].join("\n"),
    ),
    ...profileFooter(receiptProfile, "Thank you")
      .split("\n")
      .map((row) => renderReceiptRasterParagraph(row, paperSize)),
    asciiPrintBytes("\n\n"),
    new Uint8Array([0x1d, 0x56, 0x42, 0x00]),
  );
  return concatPrintBytes(chunks);
};

const buildHybridKitchenTicketBytes = async (orders: Order[], paperSize: PrinterPaperSize) => {
  if (orders.length === 0) return new Uint8Array();
  await ensureReceiptFont();
  const baseOrder = orders[0];
  const dashedDivider = receiptDivider(paperSize, "-");
  const chunks: Uint8Array[] = [
    new Uint8Array([0x1b, 0x40, 0x1b, 0x74, 0x1e, 0x1b, 0x61, 0x00]),
    asciiPrintBytes(
      [
        ...(deployment.demoMode ? ["DEMO - TEMPORARY DATA"] : []),
        `Order ID: ${orders.length === 1 ? getOrderLabel(baseOrder) : `Multiple (${orders.length})`}`,
        `Table: ${getTableLabel(baseOrder)}`,
        ...(isTakeawayOrder(baseOrder) ? [`Name: ${getOrderCustomerName(baseOrder)}`] : []),
        `Type: ${baseOrder.orderType || baseOrder.type || "-"}`,
        dashedDivider,
      ].join("\n") + "\n",
    ),
  ];

  for (const entry of getOrderNoteLines(orders)) {
    chunks.push(
      renderReceiptRasterRow(
        orders.length === 1
          ? `Order note: ${entry.note}`
          : `Order note ${entry.label}: ${entry.note}`,
        "",
        paperSize,
        false,
      ),
    );
  }
  if (getOrderNoteLines(orders).length > 0) {
    chunks.push(asciiPrintBytes(`${dashedDivider}\n`));
  }

  for (const order of orders) {
    for (const item of getKitchenPrintableItems(order)) {
      chunks.push(renderReceiptRasterRow(getKitchenItemTitle(item, true), "", paperSize, true));
      for (const entry of getKitchenSelectionLines(item, true)) {
        chunks.push(renderReceiptRasterRow(entry, "", paperSize, false));
      }
      const note = item.customerNote?.trim();
      if (note) chunks.push(renderReceiptRasterRow(`Note: ${note}`, "", paperSize, false));
      chunks.push(asciiPrintBytes(`${dashedDivider}\n`));
    }
  }

  chunks.push(new Uint8Array([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]));
  return concatPrintBytes(chunks);
};

const buildKitchenSessionTicketText = (
  orders: Order[],
  _shopName: string,
  paperSize: PrinterPaperSize,
  myanmar: boolean,
): string => {
  const baseOrder = orders[0];
  const tableLabel = getTableLabel(baseOrder);
  const lines = [
    ...(deployment.demoMode ? ["DEMO - TEMPORARY DATA"] : []),
    `Order ID: ${orders.length === 1 ? getOrderLabel(baseOrder) : `Multiple (${orders.length})`}`,
    `Table: ${tableLabel}`,
    ...(isTakeawayOrder(baseOrder) ? [`Name: ${getOrderCustomerName(baseOrder)}`] : []),
    `Type: ${baseOrder.orderType || baseOrder.type || "-"}`,
    ...getOrderNoteLines(orders).map((entry) =>
      orders.length === 1
        ? `Order note: ${entry.note}`
        : `Order note ${entry.label}: ${entry.note}`,
    ),
    divider(paperSize),
  ];

  for (const order of orders) {
    for (const item of getKitchenPrintableItems(order)) {
      lines.push(getKitchenItemTitle(item, myanmar));
      for (const entry of getKitchenSelectionLines(item, myanmar)) {
        lines.push(entry);
      }
      const note = item.customerNote?.trim();
      if (note) lines.push(`  Note: ${note}`);
    }
  }

  lines.push(divider(paperSize));
  return `${lines.join("\n")}\n`;
};

const buildPaymentReceiptText = ({
  orders,
  paymentMethod,
  splitTenders=[],
  receivedAmount,
  shopName,
  receiptProfile,
  paperSize,
  receiptLanguage,
}: PaymentReceiptInput & {
  paperSize: PrinterPaperSize;
  receiptLanguage: "EN" | "MM";
}): string => {
  const paidAt = new Date();
  const total = orders.reduce((sum, order) => sum + getOrderTotal(order), 0);
  const effectiveReceivedAmount = (paymentMethod === "CASH" || paymentMethod === "SPLIT") ? (receivedAmount ?? total) : total;
  const changeAmount = (paymentMethod === "CASH" || paymentMethod === "SPLIT") ? Math.max(effectiveReceivedAmount - total, 0) : 0;
  const tableLabel = orders[0] ? getTableLabel(orders[0]) : "Walk-in";
  const receiptOrderLabel =
    orders.length === 1 ? getOrderLabel(orders[0]) : `${tableLabel} session`;
  const solidDivider = receiptDivider(paperSize, "=");
  const dashedDivider = receiptDivider(paperSize, "-");
  const myanmar = receiptLanguage === "MM";

  const lines = [
    ...profileTextLines(profileHeader(receiptProfile, shopName), paperSize),
    centerReceiptText("PAYMENT RECEIPT", paperSize),
    solidDivider,
    ...buildReceiptTextInfoRows(orders, paidAt, paymentMethod, paperSize),
    dashedDivider,
    formatReceiptTextRow("Order", receiptOrderLabel, paperSize),
    "",
  ];

  for (const order of orders) {
    for (const item of getActiveReceiptItems(order)) {
      const quantity = Number(item.quantity || 0);
      lines.push(
        formatReceiptTextRow(
          `${item.quantity}x ${myanmar ? getMyanmarItemName(item) : getItemName(item)}`,
          formatPrintAmount(getReceiptItemBaseAmount(item, order.orderType) * quantity),
          paperSize,
        ),
      );
      const freeOptions = getReceiptFreeOptions(item, myanmar);
      if (freeOptions) {
        lines.push(formatReceiptTextRow(`  ${freeOptions}`, formatPrintAmount(0), paperSize));
      }
      for (const extra of getReceiptAdjustments(item, myanmar)) {
        lines.push(
          formatReceiptTextRow(
            `  ${extra.name}`,
            formatPrintAmount(extra.amount),
            paperSize,
          ),
        );
      }
      lines.push(dashedDivider);
    }
  }

  if (orders[0]?.orderType === "DELIVERY") {
    lines.push(
      formatReceiptTextRow(
        "Delivery fee",
        formatPrintAmount(getReceiptDeliveryFeeAmount(orders)),
        paperSize,
      ),
    );
  }

  lines.push(
    solidDivider,
    ...receiptShares(splitTenders).map(t=>formatReceiptTextRow(t.label,t.amount,paperSize)),
    formatReceiptTextRow("Total", formatPrintAmount(total), paperSize),
    formatReceiptTextRow("Received", formatPrintAmount(effectiveReceivedAmount), paperSize),
    formatReceiptTextRow("Change", formatPrintAmount(changeAmount), paperSize),
    solidDivider,
    ...profileTextLines([profileFooter(receiptProfile)], paperSize),
  );

  return `${lines.join("\n")}\n`;
};

const buildDeliverySlipText = ({
  orders,
  shopName,
  receiptProfile,
  paperSize,
  kitchenLanguage,
}: {
  orders: Order[];
  shopName?: string;
  receiptProfile?: ReceiptProfile;
  paperSize: PrinterPaperSize;
  kitchenLanguage: "EN" | "MM";
}): string => {
  const formatRow = (label: string, amount: string, paper: PrinterPaperSize) =>
    formatReceiptTextRow(label, amount, paper, true);
  const paidAt = new Date();
  const order = orders[0];
  const tableLabel = order ? getTableLabel(order) : "Delivery";
  const receiptOrderLabel = orders.length === 1 ? getOrderLabel(order) : `${tableLabel} session`;
  const solidDivider = receiptDivider(paperSize, "=");
  const dashedDivider = receiptDivider(paperSize, "-");
  const myanmar = kitchenLanguage === "MM";

  const lines = [
    ...profileTextLines(profileHeader(receiptProfile, shopName), paperSize),
    centerReceiptText("UNPAID DELIVERY SLIP", paperSize),
    solidDivider,
    ...buildReceiptTextInfoRows(orders, paidAt, "CASH", paperSize).filter(
      (line) => !line.includes("Method"),
    ),
    dashedDivider,
    formatRow("Order", receiptOrderLabel, paperSize),
    "",
  ];

  for (const receiptOrder of orders) {
    for (const item of getActiveReceiptItems(receiptOrder)) {
      const quantity = Number(item.quantity || 0);
      lines.push(
        formatRow(
          `${item.quantity}x ${myanmar ? getMyanmarItemName(item) : getItemName(item)}`,
          formatPrintAmount(getReceiptItemBaseAmount(item, receiptOrder.orderType) * quantity),
          paperSize,
        ),
      );
      const freeOptions = getReceiptFreeOptions(item, myanmar);
      if (freeOptions) {
        lines.push(formatRow(`  ${freeOptions}`, formatPrintAmount(0), paperSize));
      }
      for (const extra of getReceiptAdjustments(item, myanmar)) {
        lines.push(
          formatRow(`  ${extra.name}`, formatPrintAmount(extra.amount), paperSize),
        );
      }
      lines.push(dashedDivider);
    }
  }

  if (orders[0]?.orderType === "DELIVERY") {
    lines.push(
      formatRow("Delivery fee", formatPrintAmount(getReceiptDeliveryFeeAmount(orders)), paperSize),
    );
  }

  lines.push(
    solidDivider,
    formatRow(
      "Total",
      formatPrintAmount(orders.reduce((sum, receiptOrder) => sum + getOrderTotal(receiptOrder), 0)),
      paperSize,
    ),
    solidDivider,
    ...profileTextLines([profileFooter(receiptProfile, "Please deliver this order")], paperSize),
  );

  return `${lines.join("\n")}\n`;
};

const buildHybridDeliverySlipBytes = async ({
  orders,
  shopName,
  receiptProfile,
  paperSize,
  kitchenLanguage,
}: {
  orders: Order[];
  shopName?: string;
  receiptProfile?: ReceiptProfile;
  paperSize: PrinterPaperSize;
  kitchenLanguage: "EN" | "MM";
}) => {
  await ensureReceiptFont();
  const paidAt = new Date();
  const order = orders[0];
  const solidDivider = receiptDivider(paperSize, "=");
  const dashedDivider = receiptDivider(paperSize, "-");
  const total = orders.reduce((sum, receiptOrder) => sum + getOrderTotal(receiptOrder), 0);
  const myanmar = kitchenLanguage === "MM";

  const chunks: Uint8Array[] = [
    new Uint8Array([0x1b, 0x40, 0x1b, 0x74, 0x1e, 0x1b, 0x61, 0x00]),
    ...profileHeader(receiptProfile, shopName).flatMap((line) =>
      line.split("\n").map((row) => renderReceiptRasterParagraph(row, paperSize)),
    ),
    asciiPrintBytes(
      [centerReceiptText("UNPAID DELIVERY SLIP", paperSize), solidDivider].join("\n") + "\n",
    ),
  ];

  if (myanmar) {
    chunks.push(
      renderReceiptRasterParagraph(`Name: ${order?.customerName || "-"}`, paperSize, true),
      renderReceiptRasterParagraph(
        `Delivery Address: ${getDeliveryReceiptDetails(order).address}`,
        paperSize,
        false,
      ),
    );

    const locationNote = getDeliveryReceiptDetails(order).locationNote;
    if (locationNote) {
      chunks.push(
        renderReceiptRasterParagraph(`Location / Note: ${locationNote}`, paperSize, false),
      );
    }
    chunks.push(renderReceiptRasterParagraph(`Time: ${formatTime(paidAt)}`, paperSize, false));
    chunks.push(
      renderReceiptRasterParagraph(
        `Delivery fee: ${formatPrintAmount(getReceiptDeliveryFeeAmount(orders))}`,
        paperSize,
        true,
      ),
    );
  } else {
    chunks.push(
      asciiPrintBytes(
        [
          formatReceiptTextRow("Name", order?.customerName || "-", paperSize),
          ...(() => {
            const deliveryDetails = getDeliveryReceiptDetails(order);
            const rows = [
              formatReceiptTextRow("Delivery Address", deliveryDetails.address, paperSize),
            ];
            if (deliveryDetails.locationNote) {
              rows.push(
                formatReceiptTextRow("Location / Note", deliveryDetails.locationNote, paperSize),
              );
            }
            rows.push(formatReceiptTextRow("Time", formatTime(paidAt), paperSize));
            rows.push(
              formatReceiptTextRow(
                "Delivery fee",
                formatPrintAmount(getReceiptDeliveryFeeAmount(orders)),
                paperSize,
              ),
            );
            return rows;
          })(),
        ].join("\n") + "\n",
      ),
    );
  }

  chunks.push(
    asciiPrintBytes(
      [
        dashedDivider,
        formatReceiptTextRow(
          "Order",
          orders.length === 1 ? getOrderLabel(order) : `Delivery session`,
          paperSize,
        ),
        "",
      ].join("\n") + "\n",
    ),
  );

  for (const receiptOrder of orders) {
    for (const item of getActiveReceiptItems(receiptOrder)) {
      const quantity = Number(item.quantity || 0);
      const itemName = myanmar ? getMyanmarItemName(item) : getItemName(item);
      chunks.push(
        renderReceiptRasterRow(
          `${item.quantity}x ${itemName}`,
          formatPrintAmount(getReceiptItemBaseAmount(item, receiptOrder.orderType) * quantity),
          paperSize,
          true,
        ),
      );
      const freeOptions = getReceiptFreeOptions(item, myanmar);
      if (freeOptions) {
        chunks.push(
          renderReceiptRasterRow(`  ${freeOptions}`, formatPrintAmount(0), paperSize, false),
        );
      }
      for (const extra of getReceiptAdjustments(item, myanmar)) {
        chunks.push(
          renderReceiptRasterRow(
            `  ${extra.name}`,
            formatPrintAmount(extra.amount),
            paperSize,
            false,
          ),
        );
      }
      const note = item.customerNote?.trim();
      if (note) {
        chunks.push(renderReceiptRasterParagraph(`Note: ${note}`, paperSize, false));
      }
      chunks.push(asciiPrintBytes(`${dashedDivider}\n`));
    }
  }

  chunks.push(
    asciiPrintBytes(
      [
        solidDivider,
        formatReceiptTextRow(
          "Delivery fee",
          formatPrintAmount(getReceiptDeliveryFeeAmount(orders)),
          paperSize,
        ),
        formatReceiptTextRow("Total", formatPrintAmount(total), paperSize),
        solidDivider,

        "",
        "",
        "",
      ].join("\n"),
    ),
    ...profileFooter(receiptProfile, "Please deliver this order")
      .split("\n")
      .map((row) => renderReceiptRasterParagraph(row, paperSize)),
    asciiPrintBytes("\n\n"),
    new Uint8Array([0x1d, 0x56, 0x42, 0x00]),
  );

  return concatPrintBytes(chunks);
};

const needsProfileRaster = (profile: ReceiptProfile) =>
  /[^\x20-\x7e\n]/.test([...profileHeader(profile), profileFooter(profile)].join("\n"));
const buildProfileRasterReceipt = async (text: string, paperSize: PrinterPaperSize) => {
  await ensureReceiptFont();
  return concatPrintBytes([
    new Uint8Array([0x1b, 0x40]),
    ...text.split("\n").map((line) => renderReceiptRasterParagraph(line, paperSize)),
    new Uint8Array([0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]),
  ]);
};

const printBluetoothTicket = async (text: string, printerSettings: PrinterSettings) => {
  await printEscPosViaBluetooth(text, printerSettings);
};

const printMediumAppTicket = async (text: string, printerSettings: PrinterSettings) => {
  await printViaMediumApp(text, printerSettings);
};

const printUsbTicket = async (text: string) => {
  await printEscPosViaUsb(text);
};

const printNetworkTicket = async (text: string, printerSettings: PrinterSettings) => {
  await printEscPosViaNetwork(text, printerSettings);
};

const tryPrintNetworkTicket = async (text: string, printerSettings: PrinterSettings) => {
  try {
    await printNetworkTicket(text, printerSettings);
    return true;
  } catch (error) {
    if (isNativeNetworkPrinterAvailable()) {
      throw error;
    }

    console.warn("Network raw print failed; falling back to browser print.", error);
    return false;
  }
};

const tryPrintNetworkBytes = async (bytes: Uint8Array, printerSettings: PrinterSettings) => {
  try {
    await printEscPosBytesViaNetwork(bytes, printerSettings);
    return true;
  } catch (error) {
    if (isNativeNetworkPrinterAvailable()) throw error;
    console.warn("Network raw print failed; falling back to browser print.", error);
    return false;
  }
};

export const printKitchenTicket = async (order: Order, shopName = DEFAULT_SHOP_NAME) => {
  if (!hasKitchenPrintableItems([order])) {
    throw new Error("There are no kitchen items to print for this order.");
  }

  const printerSettings = getActivePrinterSettings();
  const ticketText = buildKitchenTicketText(
    order,
    shopName,
    printerSettings.paperSize,
    printerSettings.kitchenLanguage === "MM",
  );
  const hybridBytes =
    printerSettings.kitchenLanguage === "MM" &&
    ["bluetooth", "usb", "network_ip"].includes(printerSettings.connectionMode)
      ? await buildHybridKitchenTicketBytes([order], printerSettings.paperSize)
      : null;

  if (printerSettings.connectionMode === "bluetooth") {
    if (hybridBytes) await printEscPosBytesViaBluetooth(hybridBytes, printerSettings);
    else await printBluetoothTicket(ticketText, printerSettings);
    return;
  }

  if (printerSettings.connectionMode === "network_ip") {
    if (
      hybridBytes
        ? await tryPrintNetworkBytes(hybridBytes, printerSettings)
        : await tryPrintNetworkTicket(ticketText, printerSettings)
    ) {
      return;
    }
  }

  if (printerSettings.connectionMode === "medium_app") {
    await printMediumAppTicket(ticketText, printerSettings);
    return;
  }

  if (printerSettings.connectionMode === "usb") {
    if (hybridBytes) await printEscPosBytesViaUsb(hybridBytes);
    else await printUsbTicket(ticketText);
    return;
  }

  const printLayout = getBrowserPrintLayout(printerSettings.paperSize);
  const printWindow = window.open("", "_blank", "width=420,height=640");
  if (!printWindow) {
    throw new Error("Popup blocked. Allow popups to print kitchen tickets.");
  }

  printWindow.document.write(`
    <html>
      <head>
        <title>Kitchen Ticket ${escapeHtml(getOrderLabel(order))}</title>
          <style>
          /* Embed a Myanmar-capable font for PDF/browser print output.
             Place a font file at /fonts/NotoSansMyanmar-Regular.ttf in the frontend public folder.
          */
          @font-face {
            font-family: 'Noto Sans Myanmar';
            src: local('Noto Sans Myanmar'), url('/fonts/NotoSansMyanmar-Regular.ttf') format('truetype');
            font-weight: 400;
            font-style: normal;
            font-display: swap;
          }
          @page {
            margin: 0;
            size: ${printLayout.pageWidth} 120mm;
          }

          * {
            box-sizing: border-box;
          }

          html,
          body {
            height: auto;
            margin: 0;
            width: ${printLayout.pageWidth};
          }

          body {
            color: #111;
            display: inline-block;
            font-family: 'Noto Sans Myanmar', 'Pyidaungsu', 'Myanmar Text', Arial, sans-serif;
            font-size: 13px;
            padding: 4mm 4mm 0;
          }

          main {
            width: ${printLayout.contentWidth};
          }

          h1 {
            display: none;
          }

          .row {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            margin: 3px 0;
          }

          .label {
            color: #444;
          }

          .strong {
            font-weight: 700;
          }

          .text-right {
            text-align: right;
          }

          .items {
            border-top: 1px dashed #111;
            margin-top: 10px;
            padding-top: 8px;
          }

          .item {
            border-bottom: 1px dashed #aaa;
            padding: 7px 0;
          }

          .item-main {
            display: flex;
            gap: 7px;
            font-size: 16px;
            font-weight: 700;
          }

          .quantity {
            min-width: 28px;
          }

          .item-meta,
          .item-note {
            font-size: 12px;
            margin-left: 35px;
            margin-top: 3px;
          }

          .item-note {
            font-weight: 700;
          }

          .order-note {
            border-top: 1px dashed #aaa;
            font-size: 12px;
            font-weight: 700;
            margin-top: 8px;
            padding-top: 6px;
          }

        </style>
      </head>
      <body>
        <main>
          ${deployment.demoMode ? `<p>DEMO - TEMPORARY DATA</p>` : ""}
          <div class="row">
            <span class="label">Order ID</span>
            <span class="strong">${escapeHtml(getOrderLabel(order))}</span>
          </div>
          <div class="row">
            <span class="label">Table</span>
            <span class="strong">${escapeHtml(getTableLabel(order))}</span>
          </div>
          ${
            isTakeawayOrder(order)
              ? `<div class="row">
                  <span class="label">Name</span>
                  <span class="strong">${escapeHtml(getOrderCustomerName(order))}</span>
                </div>`
              : ""
          }
          <div class="row">
            <span class="label">Type</span>
            <span>${escapeHtml(order.orderType || order.type || "-")}</span>
          </div>
          ${
            getOrderNote(order)
              ? `<div class="order-note">Order note: ${escapeHtml(getOrderNote(order))}</div>`
              : ""
          }
          <section class="items">
            ${renderItems(getKitchenPrintableItems(order), printerSettings.kitchenLanguage === "MM")}
          </section>
        </main>
        <script>
          ${renderPrintScript(printLayout.pageWidth, printerSettings.autoPrint)}
        </script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

export const printKitchenSessionTicket = async (orders: Order[], shopName = DEFAULT_SHOP_NAME) => {
  if (orders.length === 0) return;
  if (!hasKitchenPrintableItems(orders)) {
    throw new Error("There are no kitchen items to print for this session.");
  }

  const printerSettings = getActivePrinterSettings();
  const ticketText = buildKitchenSessionTicketText(
    orders,
    shopName,
    printerSettings.paperSize,
    printerSettings.kitchenLanguage === "MM",
  );
  const hybridBytes =
    printerSettings.kitchenLanguage === "MM" &&
    ["bluetooth", "usb", "network_ip"].includes(printerSettings.connectionMode)
      ? await buildHybridKitchenTicketBytes(orders, printerSettings.paperSize)
      : null;

  if (printerSettings.connectionMode === "bluetooth") {
    if (hybridBytes) await printEscPosBytesViaBluetooth(hybridBytes, printerSettings);
    else await printBluetoothTicket(ticketText, printerSettings);
    return;
  }

  if (printerSettings.connectionMode === "network_ip") {
    if (
      hybridBytes
        ? await tryPrintNetworkBytes(hybridBytes, printerSettings)
        : await tryPrintNetworkTicket(ticketText, printerSettings)
    ) {
      return;
    }
  }

  if (printerSettings.connectionMode === "medium_app") {
    await printMediumAppTicket(ticketText, printerSettings);
    return;
  }

  if (printerSettings.connectionMode === "usb") {
    if (hybridBytes) await printEscPosBytesViaUsb(hybridBytes);
    else await printUsbTicket(ticketText);
    return;
  }

  const printLayout = getBrowserPrintLayout(printerSettings.paperSize);
  const baseOrder = orders[0];
  const printWindow = window.open("", "_blank", "width=420,height=640");
  if (!printWindow) {
    throw new Error("Popup blocked. Allow popups to print kitchen tickets.");
  }

  const tableLabel = getTableLabel(baseOrder);
  const sessionItems = orders.flatMap((order) => getKitchenPrintableItems(order));

  printWindow.document.write(`
    <html>
      <head>
        <title>Kitchen Ticket ${escapeHtml(getDeliveryLabel(baseOrder))}</title>
        <style>
          /* Embed a Myanmar-capable font for PDF/browser print output.
             Place a font file at /fonts/NotoSansMyanmar-Regular.ttf in the frontend public folder.
          */
          @font-face {
            font-family: 'Noto Sans Myanmar';
            src: local('Noto Sans Myanmar'), url('/fonts/NotoSansMyanmar-Regular.ttf') format('truetype');
            font-weight: 400;
            font-style: normal;
            font-display: swap;
          }
          @page {
            margin: 0;
            size: ${printLayout.pageWidth} 120mm;
          }

          * {
            box-sizing: border-box;
          }

          html,
          body {
            height: auto;
            margin: 0;
            width: ${printLayout.pageWidth};
          }

          body {
            color: #111;
            display: inline-block;
            font-family: 'Noto Sans Myanmar', 'Pyidaungsu', 'Myanmar Text', Arial, sans-serif;
            font-size: 13px;
            padding: 4mm 4mm 0;
          }

          main {
            width: ${printLayout.contentWidth};
          }

          h1 {
            display: none;
          }

          .row {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            margin: 3px 0;
          }

          .label {
            color: #444;
          }

          .strong {
            font-weight: 700;
          }

          .items {
            border-top: 1px dashed #111;
            margin-top: 10px;
            padding-top: 8px;
          }

          .item {
            border-bottom: 1px dashed #aaa;
            padding: 7px 0;
          }

          .item-main {
            display: flex;
            gap: 7px;
            font-size: 16px;
            font-weight: 700;
          }

          .quantity {
            min-width: 28px;
          }

          .item-meta,
          .item-note {
            font-size: 12px;
            margin-left: 35px;
            margin-top: 3px;
          }

          .item-note {
            font-weight: 700;
          }

          .order-note {
            border-top: 1px dashed #aaa;
            font-size: 12px;
            font-weight: 700;
            margin-top: 8px;
            padding-top: 6px;
          }

        </style>
      </head>
      <body>
        <main>
          ${deployment.demoMode ? `<p>DEMO - TEMPORARY DATA</p>` : ""}
          <div class="row">
            <span class="label">Order ID</span>
            <span class="strong">${orders.length === 1 ? escapeHtml(getOrderLabel(baseOrder)) : `Multiple (${escapeHtml(orders.length)})`}</span>
          </div>
          <div class="row">
            <span class="label">Table</span>
            <span class="strong">${escapeHtml(tableLabel)}</span>
          </div>
          ${
            isTakeawayOrder(baseOrder)
              ? `<div class="row">
                  <span class="label">Name</span>
                  <span class="strong">${escapeHtml(getOrderCustomerName(baseOrder))}</span>
                </div>`
              : ""
          }
          <div class="row">
            <span class="label">Type</span>
            <span class="strong">${escapeHtml(baseOrder.orderType || baseOrder.type || "-")}</span>
          </div>
          ${getOrderNoteLines(orders)
            .map(
              (entry) =>
                `<div class="order-note">${escapeHtml(
                  orders.length === 1
                    ? `Order note: ${entry.note}`
                    : `Order note ${entry.label}: ${entry.note}`,
                )}</div>`,
            )
            .join("")}
          <section class="items">
            ${renderItems(sessionItems, printerSettings.kitchenLanguage === "MM")}
          </section>
        </main>
        <script>
          ${renderPrintScript(printLayout.pageWidth, printerSettings.autoPrint)}
        </script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

type ReceiptShare={method:"CASH"|"CARD"|"PROMPTPAY";amount:number;received:number;online?:boolean};
const receiptShares=(parts:ReceiptShare[])=>parts.map((part,i)=>({
  label:(i+1)+". "+receiptMethodLabel(part.method)+(part.online?" (Sandbox)":""),
  amount:formatPrintAmount(part.amount/100),
}));
interface PaymentReceiptInput {
  splitTenders?:ReceiptShare[];
  orders: Order[];
  paymentMethod: "CASH" | "PROMPTPAY" | "CARD" | "SPLIT";
  receivedAmount?: number;
  shopName?: string;
  receiptProfile?: ReceiptProfile;
}

const getOrderTotal = (order: Order) => Number(order.grandTotal || order.totalAmount || 0);

export const printPaymentReceipt = async ({
  orders,
  paymentMethod,
  splitTenders=[],
  receivedAmount,
  shopName,
}: PaymentReceiptInput) => {
  const printableOrders = getPrintableReceiptOrders(orders);
  if (paymentMethod==="SPLIT"){
    const total=printableOrders.reduce((n,o)=>n+Math.round(getOrderTotal(o)*100),0);
    if(!splitTenders.length||splitTenders.some(t=>!Number.isSafeInteger(t.amount)||!Number.isSafeInteger(t.received)||t.amount<=0||t.received<t.amount)||splitTenders.reduce((n,t)=>n+t.amount,0)!==total)throw new Error("Review the payment shares before printing.");
    receivedAmount=splitTenders.reduce((n,t)=>n+t.received,0)/100;
  }
  if (printableOrders.length === 0) {
    throw new Error("There are no active orders to print.");
  }

  const printerSettings = getActivePrinterSettings();
  const reservedWindow =
    printerSettings.connectionMode === "browser"
      ? window.open("", "_blank", "width=420,height=640")
      : null;
  if (printerSettings.connectionMode === "browser" && !reservedWindow)
    throw new Error("Popup blocked. Allow popups to print payment receipts.");
  let receiptProfile: ReceiptProfile;
  try {
    receiptProfile = await getReceiptProfile();
  } catch (error) {
    reservedWindow?.close();
    throw error;
  }
  const receiptText = buildPaymentReceiptText({
    orders: printableOrders,
    splitTenders,
    paymentMethod,
    receivedAmount,
    shopName,
    receiptProfile,
    paperSize: printerSettings.paperSize,
    receiptLanguage: printerSettings.receiptLanguage,
  });
  const hybridReceiptBytes =
    printerSettings.receiptLanguage === "MM" &&
    ["bluetooth", "usb", "network_ip"].includes(printerSettings.connectionMode)
      ? await buildHybridPaymentReceiptBytes({
          orders: printableOrders,
          splitTenders,
          paymentMethod,
          receivedAmount,
          shopName,
          receiptProfile,
          paperSize: printerSettings.paperSize,
        })
      : needsProfileRaster(receiptProfile) &&
          ["bluetooth", "usb", "network_ip"].includes(printerSettings.connectionMode)
        ? await buildProfileRasterReceipt(receiptText, printerSettings.paperSize)
        : null;

  if (printerSettings.connectionMode === "bluetooth") {
    if (hybridReceiptBytes) {
      return printEscPosBytesViaBluetooth(hybridReceiptBytes, printerSettings);
    }
    return printBluetoothTicket(receiptText, printerSettings);
  }

  if (printerSettings.connectionMode === "network_ip") {
    if (
      hybridReceiptBytes
        ? await tryPrintNetworkBytes(hybridReceiptBytes, printerSettings)
        : await tryPrintNetworkTicket(receiptText, printerSettings)
    ) {
      return;
    }
  }

  if (printerSettings.connectionMode === "medium_app") {
    return printMediumAppTicket(receiptText, printerSettings);
  }

  if (printerSettings.connectionMode === "usb") {
    if (hybridReceiptBytes) return printEscPosBytesViaUsb(hybridReceiptBytes);
    return printUsbTicket(receiptText);
  }

  const printLayout = getBrowserPrintLayout(printerSettings.paperSize);
  const printWindow = reservedWindow || window.open("", "_blank", "width=420,height=640");
  if (!printWindow) {
    throw new Error("Popup blocked. Allow popups to print payment receipts.");
  }

  const paidAt = new Date();
  const total = printableOrders.reduce((sum, order) => sum + getOrderTotal(order), 0);
  const effectiveReceivedAmount = (paymentMethod === "CASH" || paymentMethod === "SPLIT") ? (receivedAmount ?? total) : total;
  const changeAmount = (paymentMethod === "CASH" || paymentMethod === "SPLIT") ? Math.max(effectiveReceivedAmount - total, 0) : 0;
  const tableLabel = printableOrders[0] ? getTableLabel(printableOrders[0]) : "Walk-in";
  const orderLabels = printableOrders.map(getOrderLabel).join(", ");
  const receiptOrderLabel =
    printableOrders.length === 1 ? getOrderLabel(printableOrders[0]) : `${tableLabel} session`;

  printWindow.document.write(`
    <html>
      <head>
        <title>Payment Receipt ${escapeHtml(orderLabels)}</title>
        <style>
          /* Embed a Myanmar-capable font for PDF/browser print output.
             Place a font file at /fonts/NotoSansMyanmar-Regular.ttf in the frontend public folder.
          */
          @font-face {
            font-family: 'Noto Sans Myanmar';
            src: local('Noto Sans Myanmar'), url('/fonts/NotoSansMyanmar-Regular.ttf') format('truetype');
            font-weight: 400;
            font-style: normal;
            font-display: swap;
          }
          @page {
            margin: 0;
            size: ${printLayout.pageWidth} 120mm;
          }

          * {
            box-sizing: border-box;
          }

          html,
          body {
            height: auto;
            margin: 0;
            width: ${printLayout.pageWidth};
          }

          body {
            color: #111;
            display: inline-block;
            font-family: 'Noto Sans Myanmar', 'Pyidaungsu', 'Myanmar Text', Arial, sans-serif;
            font-size: 13px;
            padding: 4mm 4mm 0;
          }

          main {
            width: ${printLayout.contentWidth};
          }

          h1 {
            border-bottom: 2px solid #111;
            font-size: 18px;
            margin: 2px 0 8px;
            padding-bottom: 6px;
            text-align: center;
            text-transform: uppercase;
          }

          .shop {
            font-size: 16px;
            font-weight: 700;
            line-height: 1.25;
            text-align: center;
          }

          .shop-subtitle {
            font-size: 12px;
            font-weight: 600;
            text-align: center;
          }

          .row {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            margin: 4px 0;
          }

          .stacked-row {
            display: flex;
            flex-direction: column;
            gap: 2px;
            margin: 4px 0;
          }

          .label {
            color: #444;
          }

          .strong {
            font-weight: 700;
          }

          .orders {
            border-top: 1px dashed #111;
            margin-top: 10px;
            padding-top: 8px;
          }

          .item {
            border-bottom: 1px dashed #aaa;
            padding: 6px 0;
          }

          .item-main {
            display: flex;
            font-weight: 700;
            gap: 10px;
            justify-content: space-between;
          }

          .item-sub {
            color: #333;
            display: flex;
            font-size: 12px;
            gap: 10px;
            justify-content: space-between;
            margin-top: 3px;
            padding-left: 10px;
          }

          .total {
            border-top: 2px solid #111;
            font-size: 16px;
            font-weight: 700;
            margin-top: 8px;
            padding-top: 8px;
          }

          .footer {
            border-top: 1px dashed #aaa;
            break-after: avoid;
            margin-top: 10px;
            padding-top: 8px;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <main>
          ${profileHtml(receiptProfile)}
          <h1>Payment Receipt</h1>
          ${renderBrowserReceiptInfoRows(orders, paidAt, paymentMethod)}
          <section class="orders">
            <div class="row strong">
              <span>Order</span>
              <span>${escapeHtml(receiptOrderLabel)}</span>
            </div>
            ${renderReceiptItems(printableOrders, printerSettings.receiptLanguage === "MM")}
          </section>
          ${
            isDeliveryReceipt(printableOrders)
              ? `<div class="row total">
                  <span>Delivery fee</span>
                  <span>${escapeHtml(formatPrintAmount(getReceiptDeliveryFeeAmount(printableOrders)))}</span>
                </div>`
              : ""
          }
          ${receiptShares(splitTenders).map(t=>'<div class="row"><span>'+escapeHtml(t.label)+'</span><span>'+escapeHtml(t.amount)+'</span></div>').join("")}
          <div class="row total">
            <span>Total</span>
            <span>${escapeHtml(formatPrintAmount(total))}</span>
          </div>
          <div class="row">
            <span class="label">Received</span>
            <span>${escapeHtml(formatPrintAmount(effectiveReceivedAmount))}</span>
          </div>
          <div class="row">
            <span class="label">Change</span>
            <span>${escapeHtml(formatPrintAmount(changeAmount))}</span>
          </div>
          <div class="footer" style="white-space:pre-line;overflow-wrap:anywhere">${escapeHtml(profileFooter(receiptProfile))}</div>
        </main>
        <script>
          ${renderPrintScript(printLayout.pageWidth, printerSettings.autoPrint)}
        </script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

export const printDeliverySlip = async (orders: Order[], shopName = DEFAULT_SHOP_NAME) => {
  const printableOrders = getPrintableReceiptOrders(orders);
  if (printableOrders.length === 0) return;

  const printerSettings = getActivePrinterSettings();
  const reservedWindow =
    printerSettings.connectionMode === "browser"
      ? window.open("", "_blank", "width=420,height=640")
      : null;
  if (printerSettings.connectionMode === "browser" && !reservedWindow)
    throw new Error("Popup blocked. Allow popups to print delivery slips.");
  let receiptProfile: ReceiptProfile;
  try {
    receiptProfile = await getReceiptProfile();
  } catch (error) {
    reservedWindow?.close();
    throw error;
  }
  const slipText = buildDeliverySlipText({
    orders: printableOrders,
    shopName,
    receiptProfile,
    paperSize: printerSettings.paperSize,
    kitchenLanguage: printerSettings.kitchenLanguage,
  });
  const hybridSlipBytes =
    printerSettings.kitchenLanguage === "MM" &&
    ["bluetooth", "usb", "network_ip"].includes(printerSettings.connectionMode)
      ? await buildHybridDeliverySlipBytes({
          orders: printableOrders,
          shopName,
          receiptProfile,
          paperSize: printerSettings.paperSize,
          kitchenLanguage: printerSettings.kitchenLanguage,
        })
      : needsProfileRaster(receiptProfile) &&
          ["bluetooth", "usb", "network_ip"].includes(printerSettings.connectionMode)
        ? await buildProfileRasterReceipt(slipText, printerSettings.paperSize)
        : null;

  if (printerSettings.connectionMode === "bluetooth") {
    if (hybridSlipBytes) return printEscPosBytesViaBluetooth(hybridSlipBytes, printerSettings);
    return printBluetoothTicket(slipText, printerSettings);
  }

  if (printerSettings.connectionMode === "network_ip") {
    if (
      hybridSlipBytes
        ? await tryPrintNetworkBytes(hybridSlipBytes, printerSettings)
        : await tryPrintNetworkTicket(slipText, printerSettings)
    ) {
      return;
    }
  }

  if (printerSettings.connectionMode === "medium_app") {
    return printMediumAppTicket(slipText, printerSettings);
  }

  if (printerSettings.connectionMode === "usb") {
    if (hybridSlipBytes) return printEscPosBytesViaUsb(hybridSlipBytes);
    return printUsbTicket(slipText);
  }

  const printLayout = getBrowserPrintLayout(printerSettings.paperSize);
  const printWindow = reservedWindow || window.open("", "_blank", "width=420,height=640");
  if (!printWindow) {
    throw new Error("Popup blocked. Allow popups to print delivery slips.");
  }

  const paidAt = new Date();
  const order = printableOrders[0];
  const total = printableOrders.reduce((sum, receiptOrder) => sum + getOrderTotal(receiptOrder), 0);
  const orderLabels = printableOrders.map(getOrderLabel).join(", ");
  const receiptOrderLabel =
    printableOrders.length === 1
      ? getOrderLabel(printableOrders[0])
      : `${getTableLabel(order)} session`;
  const deliveryDetails = getDeliveryReceiptDetails(order);
  const deliveryFee = formatPrintAmount(getReceiptDeliveryFeeAmount(printableOrders));

  printWindow.document.write(`
    <html>
      <head>
        <title>Unpaid Delivery Slip ${escapeHtml(orderLabels)}</title>
        <style>
          /* Embed a Myanmar-capable font for PDF/browser print output.
             Place a font file at /fonts/NotoSansMyanmar-Regular.ttf in the frontend public folder.
          */
          @font-face {
            font-family: 'Noto Sans Myanmar';
            src: local('Noto Sans Myanmar'), url('/fonts/NotoSansMyanmar-Regular.ttf') format('truetype');
            font-weight: 400;
            font-style: normal;
            font-display: swap;
          }
          @page {
            margin: 0;
            size: ${printLayout.pageWidth} 120mm;
          }

          * {
            box-sizing: border-box;
          }

          html,
          body {
            height: auto;
            margin: 0;
            width: ${printLayout.pageWidth};
          }

          body {
            color: #111;
            display: inline-block;
            font-family: 'Noto Sans Myanmar', 'Pyidaungsu', 'Myanmar Text', Arial, sans-serif;
            font-size: 13px;
            padding: 4mm 4mm 0;
          }

          main {
            width: ${printLayout.contentWidth};
          }

          h1 {
            border-bottom: 2px solid #111;
            font-size: 18px;
            margin: 2px 0 8px;
            padding-bottom: 6px;
            text-align: center;
            text-transform: uppercase;
          }

          .shop {
            font-size: 16px;
            font-weight: 700;
            line-height: 1.25;
            text-align: center;
          }

          .shop-subtitle {
            font-size: 12px;
            font-weight: 600;
            text-align: center;
          }

          .row {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            margin: 4px 0;
          }

          .stacked-row {
            display: flex;
            flex-direction: column;
            gap: 2px;
            margin: 4px 0;
          }

          .label {
            color: #444;
          }

          .strong {
            font-weight: 700;
          }

          .orders {
            border-top: 1px dashed #111;
            margin-top: 10px;
            padding-top: 8px;
          }

          .item {
            border-bottom: 1px dashed #aaa;
            padding: 6px 0;
          }

          .item-main {
            display: flex;
            font-weight: 700;
            gap: 10px;
            justify-content: space-between;
          }

          .item-sub {
            color: #333;
            display: flex;
            font-size: 12px;
            gap: 10px;
            justify-content: space-between;
            margin-top: 3px;
            padding-left: 10px;
          }

          .total {
            border-top: 2px solid #111;
            font-size: 16px;
            font-weight: 700;
            margin-top: 8px;
            padding-top: 8px;
          }

          .footer {
            border-top: 1px dashed #aaa;
            break-after: avoid;
            margin-top: 10px;
            padding-top: 8px;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <main>
          ${profileHtml(receiptProfile)}
          <h1>UNPAID DELIVERY SLIP</h1>
          <div class="row">
            <span class="label">Name</span>
            <span class="strong">${escapeHtml(order?.customerName || "-")}</span>
          </div>
          <div class="stacked-row">
            <span class="label">Delivery Address</span>
            <span class="strong">${escapeHtml(deliveryDetails.address)}</span>
          </div>
          ${
            deliveryDetails.locationNote
              ? `<div class="stacked-row">
                  <span class="label">Location / Note</span>
                  <span class="strong">${escapeHtml(deliveryDetails.locationNote)}</span>
                </div>`
              : ""
          }
          <div class="row">
            <span class="label">Time</span>
            <span>${escapeHtml(formatTime(paidAt))}</span>
          </div>
          <section class="orders">
            <div class="row strong">
              <span>Order</span>
              <span>${escapeHtml(receiptOrderLabel)}</span>
            </div>
            ${renderReceiptItems(printableOrders, printerSettings.kitchenLanguage === "MM")}
          </section>
          <div class="row total">
            <span>Delivery fee</span>
            <span>${escapeHtml(deliveryFee)}</span>
          </div>
          <div class="row total">
            <span>Total</span>
            <span>${escapeHtml(formatPrintAmount(total))}</span>
          </div>
          <div class="footer" style="white-space:pre-line;overflow-wrap:anywhere">${escapeHtml(profileFooter(receiptProfile, "Please deliver this order"))}</div>
        </main>
        <script>
          ${renderPrintScript(printLayout.pageWidth, printerSettings.autoPrint)}
        </script>
      </body>
    </html>
  `);
  printWindow.document.close();
};
