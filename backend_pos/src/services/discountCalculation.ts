import { Prisma } from "@prisma/client";
import { ApiError } from "../utils/errors";

export type DiscountRule = { kind: "FIXED" | "PERCENT" | "UNIT_PRICE"; value: number };
type Line = { id: string; unitPrice: Prisma.Decimal; quantity: number };

const minor = (amount: Prisma.Decimal) => BigInt(amount.times(100).toFixed(0));
const zero = BigInt(0);
const one = BigInt(1);

// Allocate integer satang by largest remainder. IDs break ties independently of
// query order. Multiplication can exceed the safe integer range even for a single bill.
export function allocateDiscount(lines: Line[], rule: DiscountRule) {
  const weights = lines.map((line) => ({
    id: line.id,
    base: minor(line.unitPrice) * BigInt(line.quantity),
  }));
  const total = weights.reduce((sum, line) => sum + line.base, zero);
  const value = minor(new Prisma.Decimal(rule.value));
  let target = value;
  if (rule.kind === "PERCENT") target = (total * value + BigInt(5000)) / BigInt(10000);
  if (rule.kind === "UNIT_PRICE") {
    if (lines.length !== 1)
      throw new ApiError(400, "Choose one item for a promotional unit price.");
    target = total - value * BigInt(lines[0]!.quantity);
  }
  if (target <= zero || target >= total)
    throw new ApiError(
      400,
      "Choose a discount that reduces the base price and leaves a positive balance.",
    );
  const shares = weights.map(({ id, base }) => ({
    id,
    base,
    amount: (target * base) / total,
    remainder: (target * base) % total,
  }));
  shares.sort((a, b) =>
    a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1,
  );
  let remaining = target - shares.reduce((sum, row) => sum + row.amount, zero);
  const result = new Map<string, Prisma.Decimal>();
  for (const row of shares) {
    if (remaining > zero) {
      row.amount += one;
      remaining -= one;
    }
    if (row.base > zero && row.amount >= row.base)
      throw new ApiError(400, "The discount would leave a free item. Choose a smaller amount.");
    result.set(row.id, new Prisma.Decimal(row.amount.toString()).div(100));
  }
  return result;
}
