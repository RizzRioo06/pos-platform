import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const exports = {};
const javascript = ts.transpileModule(
  readFileSync(new URL("../src/lib/paymentSocket.ts", import.meta.url), "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
vm.runInNewContext(javascript, { exports });

test("one grouped payment event updates every paid order", () => {
  const current = [
    { id: "order-a", paymentStatus: "UNPAID", label: "A" },
    { id: "order-b", paymentStatus: "UNPAID", label: "B" },
    { id: "order-c", paymentStatus: "UNPAID", label: "C" },
  ];

  const updated = exports.applyPaymentConfirmation(current, {
    orderIds: ["order-a", "order-b"],
    orders: [
      { id: "order-a", paymentStatus: "PAID", paymentMethod: "CASH" },
      { id: "order-b", paymentStatus: "PAID", paymentMethod: "CASH" },
    ],
  });

  assert.equal(updated[0].paymentStatus, "PAID");
  assert.equal(updated[0].paymentMethod, "CASH");
  assert.equal(updated[0].label, "A");
  assert.equal(updated[1].paymentStatus, "PAID");
  assert.equal(updated[2], current[2]);
});

test("legacy single-order payment events remain compatible", () => {
  const current = [{ id: "order-a", paymentStatus: "UNPAID" }];
  const updated = exports.applyPaymentConfirmation(current, "order-a");
  assert.equal(updated[0].paymentStatus, "PAID");

  const objectUpdated = exports.applyPaymentConfirmation(current, {
    id: "order-a",
    paymentStatus: "PAID",
    paymentMethod: "PROMPTPAY",
  });
  assert.equal(objectUpdated[0].paymentMethod, "PROMPTPAY");
});
