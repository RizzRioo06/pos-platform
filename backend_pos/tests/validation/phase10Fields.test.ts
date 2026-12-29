import assert from "node:assert/strict";
import test from "node:test";
import {
  dateRange,
  queryDateLabel,
  shiftDateLabel,
  shopDateLabel,
} from "../../src/utils/shopCalendar";
import {
  inventoryId,
  nonNegativeNumber,
  positiveNumber,
  requiredText,
} from "../../src/validators/inventoryFields";
import { ApiError } from "../../src/utils/errors";

const invalid = (error: unknown) => error instanceof ApiError && error.statusCode === 400;

test("inventory forms accept numeric strings and reject coercion and out-of-range IDs", () => {
  assert.equal(positiveNumber(" 0.25 ", "qty"), 0.25);
  assert.equal(nonNegativeNumber("0", "stock"), 0);
  assert.equal(inventoryId("42", "id"), 42);
  assert.equal(requiredText("  kg  ", "unit"), "kg");
  for (const value of [null, undefined, false, true, [], [1], {}, "", " ", Infinity, NaN, "-1"]) {
    for (const parse of [nonNegativeNumber, positiveNumber, inventoryId])
      assert.throws(() => parse(value, "field"), invalid);
  }
  for (const id of [0, "1.2", 2147483648]) assert.throws(() => inventoryId(id, "id"), invalid);
  assert.throws(() => positiveNumber(0, "cost"), invalid);
  assert.throws(() => requiredText(" ", "name"), invalid);
});

test("shop dates reject impossible days, preserve labels and handle leap and year boundaries", () => {
  for (const value of [
    undefined,
    "",
    "2026-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-02-30T12:00:00Z",
    "0000-01-01",
  ]) {
    assert.throws(() => queryDateLabel(value, "date"), invalid);
  }
  assert.throws(() => dateRange("2026-02-28", "2026-02-27"), invalid);
  assert.equal(queryDateLabel("2024-02-29", "date"), "2024-02-29");
  assert.equal(queryDateLabel("2024-02-29T23:59:00", "date"), "2024-02-29");
  assert.equal(shiftDateLabel("2024-03-01", -1), "2024-02-29");
  assert.equal(shiftDateLabel("2025-12-31", 1), "2026-01-01");
  const instant = new Date("2026-08-05T17:00:00Z");
  assert.equal(queryDateLabel("2026-08-05T12:00:00-05:00", "date"), shopDateLabel(instant));
});
