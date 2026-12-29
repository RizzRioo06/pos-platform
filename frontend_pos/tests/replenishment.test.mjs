import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
after(() => {
  restore();
  dom.window.close();
});

const modules = {
  react: React,
  "jsx-runtime": jsx,
  "react-hot-toast": { default: { success() {} } },
  "react-router-dom": {
    Link: ({ to, children }) => React.createElement("a", { href: to }, children),
    useSearchParams: () => [new URLSearchParams(window.location.search), () => {}],
  },
  errors: { getErrorMessage: (e) => e.message },
  format: { formatCurrency: (n) => "THB " + n },
};
function load(path) {
  const exports = {};
  const source = readFileSync(new URL("../src/features/admin/" + path, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    window,
    document,
    FormData: window.FormData,
    require(name) {
      const key = name.split("/").at(-1);
      if (!Object.hasOwn(modules, key)) throw Error("Unknown dependency " + name);
      return modules[key];
    },
  });
  return exports;
}
modules.catalog = load("catalog.ts");
modules.productStock = load("lib/productStock.ts");
modules.replenishment = load("lib/replenishment.ts");
modules.ForecastDetails = load("components/ForecastDetails.tsx");
modules.PurchasingTrends = load("components/PurchasingTrends.tsx");
const { valuation, buildReorder, planFilters } = modules.replenishment;
const item = {
  id: "a",
  nameEn: "Runner",
  sku: "SHOE-01",
  stock: 2,
  initialStock: 10,
  onOrder: 3,
  category: { nameEn: "Footwear" },
  unitCost: "4.52",
  stockValue: "9.04",
  supplierId: "s",
  supplierName: "Supply",
  updatedAt: "2026-11-01T12:00:00.000Z",
  unitsSold: 1,
  isAvailable: true,
  slowMoving: true,
  sendToKitchen: false,
};
const unpriced = { ...item, id: "b", sku: "SHOE-02", unitCost: null, stockValue: null };
const zero = { ...item, id: "c", sku: "SHOE-03", unitCost: "0.00", stockValue: "0.00" };
const other = { ...item, id: "d", sku: "SHOE-04", supplierId: "x", supplierName: "Other" };
const covered = { ...item, id: "e", onOrder: 8 };
const items = [item, unpriced, zero, other, covered];

test("stock value distinguishes free and unknown units and counts only target gaps as reorders", () => {
  const value = valuation(items.slice(0, 3));
  assert.equal(value.known, 9.04);
  assert.equal(value.missing, 2);
  assert.equal(value.units, 6);
  assert.equal(planFilters["Covered by deliveries"](covered), true);
  for (const p of [covered, { ...item, initialStock: 0 }, { ...item, stock: 3 }])
    assert.equal(planFilters.Reorder(p), false);
  assert.equal(planFilters.Reorder({ ...item, stock: 0 }), true);
});

test("draft rechecks the entire selection and keeps unknown and zero costs distinct", () => {
  for (const ids of ["a,a", "a,e", "a,d", "a,missing", ""])
    assert.equal(buildReorder(items, ids), null);
  const many = Array.from({ length: 101 }, (_, id) => ({ ...item, id: String(id) }));
  assert.equal(buildReorder(many, many.map((p) => p.id).join(",")), null);
  const draft = buildReorder(items, "a,b,c");
  assert.equal(draft.lines[0].quantity, "5");
  assert.equal(draft.lines[1].cost, "");
  assert.equal(draft.lines[2].cost, "0.00");
  assert.equal(buildReorder([{ ...item, supplierId: null }], "a").supplierId, "");
});

test("planning to purchase refreshes quantities, blocks mixed suppliers, and displays conflicts", async () => {
  let products = items;
  let submitted;
  modules.productStockApi = {
    getStockPlan: async () => ({
      products,
      start: "2026-10-01",
      end: "2026-10-30",
      timeZone: "Asia/Bangkok",
    }),
  };
  modules.supplierApi = {
    listSuppliers: async () => [{ id: "s", isActive: true, name: "Supply" }],
  };
  modules.purchaseApi = {
    listPurchases: async () => ({ orders: [] }),
    createPurchase: async (...args) => {
      submitted = args;
      throw Error("Stock changed. Refresh planning.");
    },
  };
  const { ReplenishmentPanel } = load("components/ReplenishmentPanel.tsx");
  const Purchase = load("pages/PurchaseOrdersPage.tsx").default;
  const root = createRoot(document.querySelector("main"));
  const boxes = () => document.querySelectorAll('input[type="checkbox"]');
  try {
    await React.act(async () => root.render(React.createElement(ReplenishmentPanel)));
    assert.equal(boxes().length, 4);
    assert.match(document.body.textContent, /2 units without cost/);
    await React.act(async () => boxes()[0].click());
    assert.equal(boxes()[3].disabled, true);
    await React.act(async () => boxes()[2].click());
    const link = document.querySelector('a[href*="reorder="]');
    assert.equal(link.getAttribute("href"), "/admin/purchase-orders?reorder=a,c");
    products = [{ ...item, onOrder: 4 }, zero];
    window.history.pushState({}, "", link.href);
    await React.act(async () => root.render(React.createElement(Purchase)));
    assert.equal(document.querySelector('[name="supplier"]').value, "s");
    const fields = [...document.querySelectorAll('input[type="number"]')];
    assert.deepEqual(
      fields.map((f) => f.value),
      ["4", "4.52", "5", "0.00"],
    );
    assert.equal(submitted, undefined);
    document.querySelector('[name="reference"]').value = "PLAN-01";
    await React.act(async () => document.querySelector("form").requestSubmit());
    assert.equal(submitted[0], "s");
    assert.equal(submitted[1], "PLAN-01");
    assert.equal(submitted[2][0].expected.onOrder, 4);
    assert.equal(submitted[2][0].expected.updatedAt, item.updatedAt);
    assert.equal(submitted[2][1].unitCost, 0);
    assert.match(document.querySelector('[role="alert"]').textContent, /Stock changed/);
    assert.ok(document.querySelector('a[href*="plan=1"]'));
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("retry loads planning and supplier filter keeps unknown costs separate from zero", async () => {
  let attempts = 0;
  modules.productStockApi = {
    getStockPlan: async () => {
      if (!attempts++) throw Error("Temporarily offline");
      return {
        products: [{ ...item, receivedAt: "2026-11-01T18:00:00.000Z" }, unpriced, zero, other],
        start: "2026-10-01",
        end: "2026-10-30",
        timeZone: "Asia/Bangkok",
      };
    },
  };
  const { ReplenishmentPanel } = load("components/ReplenishmentPanel.tsx");
  const root = createRoot(document.querySelector("main"));
  try {
    await React.act(async () => root.render(React.createElement(ReplenishmentPanel)));
    assert.match(document.querySelector('[role="alert"]').textContent, /offline/);
    await React.act(async () => document.querySelector("button").click());
    assert.match(document.body.textContent, /Received 2 Nov 2026/);
    const filter = document.querySelector("select");
    await React.act(async () => {
      filter.value = "s";
      filter.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(document.querySelectorAll("[type=checkbox]").length, 3);
    const missing = [...document.querySelectorAll("button")].find((b) =>
      b.textContent.startsWith("Missing cost"),
    );
    await React.act(async () => missing.click());
    assert.equal(document.querySelectorAll("[type=checkbox]").length, 1);
    assert.match(document.body.textContent, /SHOE-02/);
    await React.act(async () => document.querySelector("[type=checkbox]").click());
    assert.match(document.querySelector('[role="status"]').textContent, /Cost incomplete/);
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("a manual purchase still opens with an empty order without needing the planning endpoint", async () => {
  window.history.pushState({}, "", "/admin/purchase-orders");
  modules.productStockApi = { listTrackedProducts: async () => items };
  modules.supplierApi = {
    listSuppliers: async () => [{ id: "s", isActive: true, name: "Supply" }],
  };
  modules.purchaseApi = { listPurchases: async () => ({ orders: [] }) };
  const Purchase = load("pages/PurchaseOrdersPage.tsx").default;
  const root = createRoot(document.querySelector("main"));
  try {
    await React.act(async () => root.render(React.createElement(Purchase)));
    await React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === "New purchase order")
        .click(),
    );
    assert.equal(document.querySelector('[name="supplier"]').value, "");
    assert.equal(document.querySelectorAll('input[type="number"]').length, 0);
    assert.equal(document.querySelector("form button").disabled, true);
  } finally {
    await React.act(async () => root.unmount());
  }
});

const fast = {
  ...item,
  initialStock: 5,
  stock: 6,
  unitsSold: 60,
  onOrder: 3,
  slowMoving: false,
  forecast: { status: "ready", observationDays: 30, daysLeft: 3, leadDays: 4 },
};
const vendor = {
  id: "s",
  name: "Supply",
  isActive: true,
  currentOrders: 3,
  previousOrders: 1,
  currentValue: "68.00",
  previousValue: "17.00",
  currentUnits: 16,
  previousUnits: 4,
  completedOrders: 2,
  timedOrders: 2,
  averageDays: 2.5,
  receivedUnits: 14,
  openUnits: 4,
  closedShortUnits: 2,
};
const samplePlan = {
  start: "2060-02-01",
  end: "2060-03-01",
  timeZone: "Asia/Bangkok",
  products: [fast],
  purchasing: { previousStart: "2060-01-02", previousEnd: "2060-01-31", suppliers: [vendor] },
};
test("forecast uses exact paid demand plus lead time independent of the target and avoids duplicate supply", () => {
  const { forecastUnits, atRisk } = modules.replenishment;
  assert.equal(buildReorder([fast], "a"), null);
  assert.equal(buildReorder([fast], "a", "14").lines[0].quantity, "27");
  assert.equal(forecastUnits(fast, 7), 13);
  assert.equal(forecastUnits({ ...fast, unitsSold: 31 }, 7), 3);
  assert.equal(atRisk(fast), true);
  assert.equal(atRisk({ ...fast, onOrder: 100 }), true);
  assert.equal(buildReorder([{ ...fast, onOrder: 100 }], "a", "14"), null);
  const unknown = { ...fast, forecast: { ...fast.forecast, leadDays: null } };
  assert.equal(forecastUnits(unknown, 7), 5);
  assert.equal(atRisk(unknown), false);
  assert.equal(
    forecastUnits(
      {
        ...fast,
        stock: 0,
        isAvailable: false,
        forecast: { ...fast.forecast, status: "stockout", daysLeft: 0 },
      },
      7,
    ),
    19,
  );
  for (const status of ["paused", "no_sales", "insufficient"])
    assert.equal(
      buildReorder([{ ...fast, forecast: { ...fast.forecast, status } }], "a", "30"),
      null,
    );
  for (const value of ["", "0", "014", "100", "7.0", "7,14"])
    assert.equal(buildReorder([fast], "a", value), null);
});

async function clickView(name) {
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  assert.ok(button && !button.disabled, name);
  await React.act(async () => button.click());
}
async function selectValue(select, value) {
  await React.act(async () => {
    select.value = value;
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
}

test("the forecast selection carries only IDs and the coverage period and refreshes the draft before review", async () => {
  let current = fast;
  modules.productStockApi = { getStockPlan: async () => ({ ...samplePlan, products: [current] }) };
  modules.supplierApi = {
    listSuppliers: async () => [{ id: "s", isActive: true, name: "Supply" }],
  };
  modules.purchaseApi = { listPurchases: async () => ({ orders: [] }) };
  const { ReplenishmentPanel } = load("components/ReplenishmentPanel.tsx");
  const Purchase = load("pages/PurchaseOrdersPage.tsx").default;
  const root = createRoot(document.querySelector("main"));
  try {
    await React.act(async () => root.render(React.createElement(ReplenishmentPanel)));
    await clickView("Forecast");
    assert.match(document.body.textContent, /3 days left/);
    assert.match(document.body.textContent, /Check delivery timing/);
    assert.match(document.body.textContent, /Order 27/);
    const days = document.querySelector("label select");
    await selectValue(days, "7");
    assert.match(document.body.textContent, /Order 13/);
    await clickView("Refresh");
    assert.match(document.body.textContent, /Order 13/);
    await React.act(async () => document.querySelector("input[type=checkbox]").click());
    assert.equal(days.disabled, true);
    const link = document.querySelector('a[href*="reorder="]');
    assert.equal(link.getAttribute("href"), "/admin/purchase-orders?reorder=a&coverage=7");
    current = { ...fast, onOrder: 5 };
    window.history.pushState({}, "", link.href);
    await React.act(async () => root.render(React.createElement(Purchase)));
    assert.equal(document.querySelector("input[type=number]").value, "11");
    assert.match(document.body.textContent, /Forecast for 7 days/);
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("purchasing comparisons work without tracked products and open the correct archived supplier receipts", async () => {
  const old = {
    ...vendor,
    name: "Old Supply",
    id: "old",
    isActive: false,
    currentValue: "0.00",
    currentOrders: 0,
    previousValue: "8.50",
    averageDays: null,
    timedOrders: 0,
  };
  modules.productStockApi = {
    getStockPlan: async () => ({
      ...samplePlan,
      products: [],
      purchasing: { ...samplePlan.purchasing, suppliers: [vendor, old] },
    }),
  };
  const { ReplenishmentPanel } = load("components/ReplenishmentPanel.tsx");
  const requests = [];
  modules.supplierApi = {
    listSuppliers: async () => [vendor, old],
    listProductReceipts: async (id) => {
      requests.push(id);
      return { receipts: [], nextCursor: null };
    },
  };
  const Suppliers = load("pages/SuppliersPage.tsx").default;
  const root = createRoot(document.querySelector("main"));
  try {
    await React.act(async () => root.render(React.createElement(ReplenishmentPanel)));
    await clickView("Purchasing");
    assert.match(document.body.textContent, /Previously THB 25.5/);
    assert.match(document.body.textContent, /2.5 days on average/);
    assert.match(document.body.textContent, /2 closed short/);
    await selectValue(document.querySelector('select[aria-label="Purchasing supplier"]'), "old");
    assert.match(document.body.textContent, /No delivery estimate/);
    assert.match(document.body.textContent, /Previously THB 8.5/);
    const link = document.querySelector('a[href*="deliveries="]');
    assert.equal(link.getAttribute("href"), "/admin/suppliers?deliveries=old");
    window.history.pushState({}, "", link.href);
    await React.act(async () => root.render(React.createElement(Suppliers)));
    assert.deepEqual(requests, ["old"]);
    assert.equal(
      document.querySelector('[aria-label="Filter deliveries by supplier"]').value,
      "old",
    );
  } finally {
    await React.act(async () => root.unmount());
  }
});
