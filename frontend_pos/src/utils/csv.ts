export type Cell = string | number | null;
function csvCell(value: Cell) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  // Spreadsheet apps can evaluate quoted text as a formula. Prefix unsafe text,
  // including leading whitespace and control characters, before CSV escaping.
  const text =
    /^[\s\p{Cc}]*[=+@\-＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function encodeCsv(rows: Cell[][]) {
  return "\ufeff" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
