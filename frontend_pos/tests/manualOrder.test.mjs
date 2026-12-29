import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const loadManualOrder = () => {
  const exports = {};
  let sequence = 0;
  const legacy = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../src/shared/legacyBoxFee.ts", import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    { exports: legacy },
  );
  const source = readFileSync(
    new URL("../src/features/admin/manualOrder.ts", import.meta.url),
    "utf8",
  );
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  vm.runInNewContext(javascript, {
    exports,
    require: (name) => {
      if (name.endsWith("/legacyBoxFee")) return legacy;
      throw Error(`Unexpected runtime dependency ${name}`);
    },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}` },
    Math,
  });
  return exports;
};

const cartItem = {
  cartId: "cart-1",
  menuItemId: "11111111-1111-4111-8111-111111111111",
  name: "Tea",
  basePrice: 20,
  addOnTotal: 5,
  modifierTotal: 2,
  boxFeeEnabled: true,
  boxFeeAmount: 3,
  unitPrice: 30,
  quantity: 2,
  note: " less sugar ",
  addOns: [],
  modifierOptions: [],
  addOnIds: ["22222222-2222-4222-8222-222222222222"],
  modifierOptionIds: ["33333333-3333-4333-8333-333333333333"],
};

test("each staff delivery starts a fresh session", () => {
  const manualOrder = loadManualOrder();
  const first = manualOrder.createManualDeliverySession();
  const second = manualOrder.createManualDeliverySession();

  assert.notEqual(first.id, second.id);
  assert.match(first.id, /^manual-/);
  assert.match(first.code, /^M-\d{6}$/);
});

test("manual delivery payload preserves its frozen session and customer details", () => {
  const manualOrder = loadManualOrder();
  const session = manualOrder.createManualDeliverySession();
  const payload = manualOrder.buildManualOrderPayload({
    orderType: "DELIVERY",
    tableId: "ignored-table",
    customerName: "  May  ",
    customerPhone: "  0812345678  ",
    deliveryAddress: "  10 Main Road  ",
    deliveryLocation: "  https://maps.test/place  ",
    deliveryFee: 15,
    deliverySession: session,
    items: [cartItem],
  });

  assert.equal(payload.tableId, null);
  assert.equal(payload.customerName, "May");
  assert.equal(payload.customerPhone, "0812345678");
  assert.equal(
    payload.deliveryAddress,
    "10 Main Road\nPhone: 0812345678\nLocation: https://maps.test/place",
  );
  assert.equal(payload.deliverySessionId, session.id);
  assert.equal(payload.deliverySessionCode, session.code);
  assert.equal(payload.items[0].customerNote, "less sugar");
});

test("dine-in payload keeps the table and removes delivery-only data", () => {
  const manualOrder = loadManualOrder();
  const payload = manualOrder.buildManualOrderPayload({
    orderType: "DINE_IN",
    tableId: "11111111-1111-4111-8111-111111111111",
    tableNumber: "Table 1",
    customerName: "Ignored",
    deliveryAddress: "Ignored",
    deliveryFee: 99,
    deliverySession: manualOrder.createManualDeliverySession(),
    items: [cartItem],
  });

  assert.equal(payload.tableNumber, "Table 1");
  assert.equal(payload.customerName, null);
  assert.equal(payload.deliveryAddress, null);
  assert.equal(payload.deliverySessionId, null);
  assert.equal(payload.deliveryFee, 0);
});

test("box fee is displayed only for takeaway and delivery", () => {
  const manualOrder = loadManualOrder();
  assert.equal(manualOrder.getManualLineUnitPrice(cartItem, "DINE_IN"), 27);
  assert.equal(manualOrder.getManualLineUnitPrice(cartItem, "TAKEAWAY"), 30);
  assert.equal(manualOrder.getManualLineUnitPrice(cartItem, "DELIVERY"), 30);
});

test("a scan only adds a unique, available SKU or exact barcode with leading zeroes", () => {
  const { findScannedItem } = loadManualOrder();
  const item = {
    sku: "RUN-B38",
    barcode: "00100200",
    isAvailable: true,
    stock: 1,
    hasStockTracking: true,
  };
  assert.equal(findScannedItem([item], " run-b38 "), item);
  assert.equal(findScannedItem([item], "00100200"), item);
  for (const query of ["100200", "0010", "", "RUN"])
    assert.equal(findScannedItem([item], query), null);
  for (const change of [{ stock: 0 }, { isAvailable: false }, { isActive: false }])
    assert.equal(findScannedItem([{ ...item, ...change }], item.sku), null);
  assert.equal(findScannedItem([item, { ...item, sku: item.barcode }], item.barcode), null);
});

test("product edits preserve live stock unless a count actually changes", () => {
  const helpers = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../src/features/admin/catalog.ts", import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText,
    { exports: helpers },
  );
  const { stockChanges, stockStatus, catalogDraft } = helpers;
  const old = { hasStockTracking: true, stock: 2, initialStock: 10 };
  assert.deepEqual({ ...stockChanges(old, old) }, {});
  assert.deepEqual({ ...stockChanges({ ...old, initialStock: 20 }, old) }, { initialStock: 20 });
  assert.deepEqual(
    { ...stockChanges({ ...old, stock: 0 }, old) },
    { stock: 0, expectedStock: 2, hasStockTracking: true },
  );
  assert.deepEqual(
    { ...stockChanges({ ...old, hasStockTracking: false }, old) },
    { hasStockTracking: false, expectedStock: 2 },
  );
  assert.equal(stockStatus(old), "low");
  assert.equal(stockStatus({ ...old, stock: 0 }), "empty");
  assert.equal(stockStatus({ ...old, stock: 3 }), "available");
  assert.equal(stockStatus({}), "untracked");
  assert.equal(catalogDraft({ sendToKitchen: false }).sendToKitchen, false);
  assert.equal(catalogDraft().sendToKitchen, true);
});
