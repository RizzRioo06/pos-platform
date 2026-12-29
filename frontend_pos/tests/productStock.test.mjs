import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(path, dependencies = {}) {
  const exports = {};
  const source = readFileSync(
    new URL("../src/features/admin/" + path + ".ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      if (!Object.hasOwn(dependencies, name)) throw Error("Unknown dependency " + name);
      return dependencies[name];
    },
  });
  return exports;
}

const { suggestedUnits, findProducts, productStatus, reviewStock, reconcileCounts, signedUnits } =
  load("lib/productStock", { "../catalog": load("catalog") });
const item = {
  id: "one",
  sku: "SHOE-B38",
  barcode: "00100200",
  nameEn: "Runner",
  nameTh: "รองเท้า",
  nameMy: "ဖိနပ်",
  category: { nameEn: "Footwear" },
  stock: 7,
  onOrder: 0,
  initialStock: 10,
  updatedAt: "2026-12-28T04:00:00.123Z",
};

test("count zero is explicit, blank or malformed entries cannot be posted", () => {
  for (const value of ["", " ", "-1", "1.5", "2e3", "+1", "2147483648"]) {
    assert.equal(reviewStock("COUNT", { item, value }).valid, false, value);
  }
  const zero = reviewStock("COUNT", { item, value: "0" });
  assert.equal(zero.valid, true);
  assert.equal(zero.delta, -7);
  assert.deepEqual(
    { ...zero.line },
    {
      menuItemId: item.id,
      sku: item.sku,
      quantity: 0,
      expectedStock: 7,
      expectedUpdatedAt: item.updatedAt,
    },
  );
  const more = reviewStock("COUNT", { item, value: "10" });
  assert.equal(signedUnits(more.delta), "+3");
  assert.equal(reviewStock("COUNT", { item, value: "7" }).delta, 0);
});

test("damage and loss deduct positive units and never exceed on-hand stock", () => {
  for (const kind of ["DAMAGE", "LOSS"]) {
    for (const value of ["0", "8", "-1", "0.5"])
      assert.equal(reviewStock(kind, { item, value }).valid, false);
    assert.match(reviewStock(kind, { item, value: "8" }).issue, /7 units on hand/);
    const adjustment = reviewStock(kind, { item, value: "3" });
    assert.equal(adjustment.valid, true);
    assert.equal(adjustment.after, 4);
    assert.equal(signedUnits(adjustment.delta), "-3");
    assert.equal(reviewStock(kind, { item, value: "7" }).after, 0);
  }
});

test("search preserves leading zeroes, translations and catalog stock thresholds", () => {
  const low = { ...item, id: "two", barcode: null, sku: null, stock: 2 };
  const empty = { ...low, id: "three", stock: 0 };
  const items = [item, low, empty];
  assert.equal(productStatus(item), "available");
  assert.equal(productStatus(low), "low");
  assert.equal(productStatus(empty), "empty");
  assert.equal(findProducts(items, " 00100200 ", "all")[0], item);
  assert.equal(findProducts(items, "shoe-b38", "empty").length, 0);
  for (const text of ["รองเท้า", "ဖိနပ်", "RUNNER", "Footwear"])
    assert.equal(findProducts(items, text, "low")[0], low);
});

test("refresh keeps untouched counts and requires recount after a change, even at the same balance", () => {
  const other = { ...item, id: "two" };
  const kept = { item: other, value: "2" };
  const drafts = [{ item, value: "8" }, kept];
  for (const changes of [
    null,
    { updatedAt: "2026-12-28T04:01:00.000Z" },
    { sku: "NEW" },
    { stock: 8 },
  ]) {
    const rows = changes ? [{ ...item, ...changes }, other] : [other];
    const reconciled = reconcileCounts(drafts, rows);
    assert.equal(reconciled.length, 1);
    assert.equal(reconciled[0], kept);
  }
});

test("replenishment accounts for open deliveries without guessing missing stock targets", () => {
  assert.equal(suggestedUnits(item), 3);
  assert.equal(suggestedUnits({ ...item, onOrder: 2 }), 1);
  assert.equal(suggestedUnits({ ...item, onOrder: 5 }), 0);
  assert.equal(suggestedUnits({ ...item, stock: 12 }), 0);
  assert.equal(suggestedUnits({ ...item, initialStock: null }), null);
  assert.equal(suggestedUnits({ ...item, initialStock: 0 }), null);
});
