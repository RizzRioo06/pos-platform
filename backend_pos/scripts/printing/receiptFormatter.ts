type MoneyLike = number | string | null | undefined;

export type ReceiptItem = {
  nameEn?: string | null;
  nameMy?: string | null;
  nameTh?: string | null;
  name?: string | null;
  quantity?: number | null;
  price?: MoneyLike;
  total?: MoneyLike;
  note?: string | null;
  modifiers?: Array<{
    nameEn?: string | null;
    nameMy?: string | null;
    nameTh?: string | null;
    extraPrice?: MoneyLike;
  }>;
  addOns?: Array<{
    nameEn?: string | null;
    nameMy?: string | null;
    nameTh?: string | null;
    price?: MoneyLike;
  }>;
};

export type ReceiptPayload = {
  shopName?: string;
  id?: string;
  orderNumber?: string | number | null;
  tableNumber?: string | number | null;
  customerName?: string | null;
  note?: string | null;
  items?: ReceiptItem[];
  orderItems?: ReceiptItem[];
  subtotal?: MoneyLike;
  discount?: MoneyLike;
  tax?: MoneyLike;
  total?: MoneyLike;
};

const lineWidthByPaper: Record<string, number> = {
  "58mm": 32,
  "80mm": 42,
};

const formatMoney = (value: MoneyLike, currency: string) => {
  const amount = Number(value ?? 0);
  return `${(Number.isFinite(amount) ? amount : 0).toLocaleString("en-US")} ${currency}`;
};

const chooseName = (item: ReceiptItem, language: string) => {
  if (language === "MM") return item.nameMy || item.nameEn || item.name || item.nameTh || "Item";
  if (language === "TH") return item.nameTh || item.nameEn || item.name || item.nameMy || "Item";
  return item.nameEn || item.name || item.nameMy || item.nameTh || "Item";
};

const pad = (left: string, right: string, width: number) => {
  const gap = Math.max(1, width - left.length - right.length);
  return `${left}${" ".repeat(gap)}${right}`;
};

export const formatKitchenReceiptText = (
  payload: ReceiptPayload,
  options: { language?: "EN" | "MM" | "TH"; paperSize?: "58mm" | "80mm"; currency?: string } = {},
) => {
  const language = options.language ?? "EN";
  const width = lineWidthByPaper[options.paperSize ?? "80mm"] ?? 42;
  const items = payload.items ?? payload.orderItems ?? [];
  const lines: string[] = [];
  const money = (value: MoneyLike) => formatMoney(value, options.currency ?? "THB");

  lines.push((payload.shopName || "Your shop").replace(/[\x00-\x1f\x7f]/g, ""));
  lines.push("=".repeat(width));
  lines.push(`Order: ${payload.orderNumber ?? payload.id ?? "N/A"}`);
  if (payload.tableNumber) lines.push(`Table: ${payload.tableNumber}`);
  if (payload.customerName) lines.push(`Customer: ${payload.customerName}`);
  lines.push("-".repeat(width));

  for (const item of items) {
    const quantity = Math.max(1, Number(item.quantity ?? 1));
    const itemTotal = item.total ?? Number(item.price ?? 0) * quantity;
    lines.push(pad(`${quantity}x ${chooseName(item, language)}`, money(itemTotal), width));

    for (const modifier of item.modifiers ?? []) {
      lines.push(`  - ${chooseName(modifier, language)} ${money(modifier.extraPrice)}`);
    }
    for (const addOn of item.addOns ?? []) {
      lines.push(`  + ${chooseName(addOn, language)} ${money(addOn.price)}`);
    }
    if (item.note) lines.push(`  Note: ${item.note}`);
  }

  lines.push("-".repeat(width));
  if (payload.subtotal != null) lines.push(pad("Subtotal", money(payload.subtotal), width));
  if (payload.discount != null) lines.push(pad("Discount", money(payload.discount), width));
  if (payload.tax != null) lines.push(pad("Tax", money(payload.tax), width));
  lines.push(pad("TOTAL", money(payload.total), width));
  if (payload.note) lines.push(`Note: ${payload.note}`);
  lines.push("=".repeat(width));

  return `${lines.join("\n")}\n`;
};

export const sampleReceiptPayloads: Record<string, ReceiptPayload> = {
  english: {
    id: "sample-en",
    orderNumber: "EN-001",
    tableNumber: "A1",
    items: [{ nameEn: "Tea Leaf Salad", quantity: 2, price: 3500, total: 7000 }],
    subtotal: 7000,
    total: 7000,
  },
  burmese: {
    id: "sample-mm",
    orderNumber: "MM-001",
    tableNumber: "B2",
    items: [
      { nameMy: "လက်ဖက်သုပ်", nameEn: "Tea Leaf Salad", quantity: 1, price: 3500, total: 3500 },
    ],
    subtotal: 3500,
    total: 3500,
  },
  thai: {
    id: "sample-th",
    orderNumber: "TH-001",
    tableNumber: "C3",
    items: [{ nameTh: "ชาร้อน", nameEn: "Hot Tea", quantity: 3, price: 1200, total: 3600 }],
    subtotal: 3600,
    total: 3600,
  },
  mixed: {
    id: "sample-mixed",
    orderNumber: "MX-001",
    tableNumber: "D4",
    items: [
      {
        nameMy: "မုန့်ဟင်းခါး အထူး",
        nameEn: "Mohinga Special",
        nameTh: "โมฮิงกา",
        quantity: 2,
        price: 4500,
        total: 9000,
        modifiers: [{ nameMy: "အစပ်လျော့", nameEn: "Less spicy", extraPrice: 0 }],
        addOns: [{ nameEn: "Boiled Egg", nameMy: "ကြက်ဥပြုတ်", price: 800 }],
        note: "No onion",
      },
    ],
    subtotal: 9800,
    discount: 300,
    tax: 0,
    total: 9500,
    note: "Long mixed-language receipt preview",
  },
};
