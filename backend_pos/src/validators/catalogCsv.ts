import { z } from "zod";
import { ApiError } from "../utils/errors";
import { createMenuSchema } from "./menu.validator";
import { money } from "./money";

const required = ["category", "nameEn", "price", "sendToKitchen"] as const;
const columns = [
  ...required,
  "sku",
  "barcode",
  "productCode",
  "variantSize",
  "variantColor",
  "stock",
  "initialStock",
  "isAvailable",
  "boxFee",
  "nameMy",
  "nameTh",
  "descriptionEn",
  "descriptionMy",
  "descriptionTh",
] as const;
export const catalogCsvFormat = { columns, required, maxRows: 500, maxBytes: 512 * 1024 };
export const previewInput = z.strictObject({
  csv: z
    .string()
    .min(1)
    .max(catalogCsvFormat.maxBytes)
    .refine(
      (value) => Buffer.byteLength(value, "utf8") <= catalogCsvFormat.maxBytes,
      "This CSV is too large.",
    ),
  createCategories: z.boolean(),
});
export const commitInput = previewInput.extend({
  preview: z.strictObject({
    id: z.string().uuid(),
    expiresAt: z.number().int().positive(),
    version: z.string().regex(/^[a-f0-9]{64}$/),
    proof: z.string().regex(/^[a-f0-9]{64}$/),
  }),
});
export type PreviewInput = z.infer<typeof previewInput>;
export type CommitInput = z.infer<typeof commitInput>;

type Column = (typeof columns)[number];
type RecordLine = { line: number; cells: string[] };
function invalid(line: number, message: string): never {
  throw new ApiError(400, "CSV line " + line + " — " + message);
}

// Strict comma-separated records. Track physical lines even inside escaped
// descriptions so errors refer to the original file, including blank lines.
function records(csv: string) {
  const rows: RecordLine[] = [];
  let line = 1,
    start = 1,
    cells: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  function finishField() {
    if (cells.length >= columns.length)
      invalid(start, "Too many columns. Check commas and quotation marks.");
    cells.push(field.trim());
    field = "";
    closed = false;
  }
  function finishRow() {
    finishField();
    if (cells.length > 1 || cells[0]) {
      if (rows.length > catalogCsvFormat.maxRows)
        invalid(
          start,
          "Split the file into batches of " + catalogCsvFormat.maxRows + " items or fewer.",
        );
      rows.push({ line: start, cells });
    }
    cells = [];
    start = line + 1;
  }
  for (let i = csv.startsWith("\uFEFF") ? 1 : 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && csv[i + 1] === "\n") i++;
      if (quoted) field += "\n";
      else finishRow();
      line++;
      continue;
    }
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (csv[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ",") finishField();
    else if (closed) invalid(line, "Unexpected character after a closing quote.");
    else if (ch === '"') {
      if (field)
        invalid(line, "Unexpected quote. Quote the whole field and double embedded quotes.");
      quoted = true;
    } else field += ch;
  }
  if (quoted) invalid(start, "Unclosed quotation mark.");
  if (field || closed || cells.length) finishRow();
  return rows;
}

const amount = z
  .string()
  .regex(/^\d+(?:\.\d{1,2})?$/, "Use a decimal amount with up to two decimal places.")
  .transform(Number)
  .pipe(money);
const flag = z
  .enum(["true", "false", "1", "0"], { error: "Use true or false." })
  .transform((value) => value === "true" || value === "1");
const count = z
  .string()
  .regex(/^\d+$/, "Use a whole non-negative quantity.")
  .transform(Number)
  .pipe(z.number().int().max(2147483647));
const text = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[^\p{Cc}]+$/u, "Remove control characters.");
const description = z
  .string()
  .max(2000)
  .regex(/^[^\x00-\x08\x0b-\x1f\x7f]*$/u, "Remove control characters.");
const fields = createMenuSchema.shape;
const rowSchema = z
  .strictObject({
    category: text,
    nameEn: text,
    price: amount.pipe(money.positive()),
    sendToKitchen: flag,
    sku: fields.sku,
    barcode: fields.barcode,
    productCode: fields.productCode,
    variantColor: text.pipe(fields.variantColor.unwrap().unwrap()).optional(),
    variantSize: text.pipe(fields.variantSize.unwrap().unwrap()).optional(),
    stock: count.optional(),
    initialStock: count.optional(),
    isAvailable: flag.optional(),
    boxFee: amount.optional(),
    nameMy: text.optional(),
    nameTh: text.optional(),
    descriptionEn: description.optional(),
    descriptionMy: description.optional(),
    descriptionTh: description.optional(),
  })
  .refine((row) => row.initialStock === undefined || row.stock !== undefined, {
    message: "Enter opening stock before setting a restock target.",
    path: ["initialStock"],
  });

export function parseCatalogCsv(csv: string) {
  const [header, ...rows] = records(csv);
  if (!header || !rows.length)
    throw new ApiError(400, "Include the header and at least one product.");
  const keys = header.cells.map((value) => {
    const key = columns.find((c) => c.toLowerCase() === value.toLowerCase());
    if (!key) invalid(header.line, "Unknown or empty header. Use the catalog template.");
    return key;
  });
  if (new Set(keys).size !== keys.length) invalid(header.line, "Column names must be unique.");
  const missing = required.filter((key) => !keys.includes(key));
  if (missing.length) invalid(header.line, "Missing columns — " + missing.join(", "));
  return rows.map(({ line, cells }) => {
    if (cells.length !== keys.length)
      return { line, errors: ["Expected " + keys.length + " fields, found " + cells.length + "."] };
    const values: Partial<Record<Column, string>> = {};
    keys.forEach((key, index) => {
      const value = cells[index];
      if (value)
        values[key] =
          key === "sendToKitchen" || key === "isAvailable" ? value.toLowerCase() : value;
    });
    const result = rowSchema.safeParse(values);
    if (!result.success)
      return {
        line,
        errors: result.error.issues.map((issue) => issue.path.join(".") + " — " + issue.message),
      };
    return { line, errors: [] as string[], row: result.data };
  });
}
