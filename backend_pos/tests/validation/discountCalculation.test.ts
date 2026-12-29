import { Prisma } from "@prisma/client";
import assert from "node:assert/strict";
import test from "node:test";
import { allocateDiscount } from "../../src/services/discountCalculation";
import { adjustmentInput } from "../../src/services/discount.service";

const line = (id: string, price: number, quantity = 1) => ({
  id,
  unitPrice: new Prisma.Decimal(price),
  quantity,
});
test("stable remainder allocation independent of database row order", () => {
  const lines = [line("c", 5), line("a", 5), line("b", 5)];
  for (const order of [lines, [...lines].reverse()]) {
    const result = allocateDiscount(order, { kind: "FIXED", value: 1 });
    assert.deepEqual(
      ["a", "b", "c"].map((id) => result.get(id)?.toNumber()),
      [0.34, 0.33, 0.33],
    );
  }
  assert.equal(
    allocateDiscount([line("a", 1.05)], { kind: "PERCENT", value: 10 })
      .get("a")
      ?.toNumber(),
    0.11,
  );
  assert.equal(
    allocateDiscount([line("a", 99999999.99)], { kind: "PERCENT", value: 99.99 })
      .get("a")
      ?.toFixed(2),
    "99989999.99",
  );
  assert.throws(() =>
    allocateDiscount([line("a", 0.01), line("b", 0.02)], { kind: "FIXED", value: 0.02 }),
  );
});
test("adjustment validation rejects client totals, unsafe values and blank reasons", () => {
  const input = { version: "a".repeat(64), itemId: null };
  const adjustment = { kind: "CUSTOM", reason: "Welcome", rule: { kind: "PERCENT", value: 5 } };
  for (const value of [0, -1, 1.001, 100, Infinity, "10"])
    assert.equal(
      adjustmentInput.safeParse({
        ...input,
        adjustment: { ...adjustment, rule: { kind: "PERCENT", value } },
      }).success,
      false,
    );
  assert.equal(adjustmentInput.safeParse({ ...input, adjustment, total: 2 }).success, false);
  assert.equal(
    adjustmentInput.safeParse({ ...input, adjustment: { ...adjustment, reason: "  " } }).success,
    false,
  );
});
