import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const load = (file, modules = {}) => {
  const exports = {};
  const { outputText } = ts.transpileModule(
    readFileSync(new URL("../src/" + file + ".ts", import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  );
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "../../../utils/csv") return load("utils/csv");
      if (Object.hasOwn(modules, name)) return modules[name];
      throw new Error("Unexpected dependency " + name);
    },
  });
  return exports;
};
const { periodChange, insightsCsv } = load("features/admin/lib/reportInsights");
const summary = {
  revenue: 120.15,
  discounts: 7.5,
  refunds: 20.05,
  net_sales: 100.1,
  expenses: 110.5,
  profit: -10.4,
  total_orders: 2,
  avg_order_value: 60.075,
  cash_sales: 100.15,
  bank_sales: 20,
};
const report = {
  summary,
  start: "2026-01-01",
  end: "2026-01-31",
  today: "2026-01-31",
  timeZone: "Asia/Bangkok",
  asOf: "2026-01-31T10:00:00Z",
  prior: { start: "2025-12-01", end: "2025-12-31", summary },
  topSkus: [{ sku: "ABC", name: ' =RUN("bad"), line', units: 1, sales: 20 }],
  cashiers: [
    { name: "@sum", payments: 1, orders: 2, cash: 100.15, promptPay: 15, card: 5, gross: 120.15 },
  ],
  valuation: { units: 3, knownValue: 21, unpricedUnits: 1, unpricedItems: 1, totalValue: null },
};

test("comparison changes use whole minor units and skip undefined percentage bases", () => {
  assert.equal(periodChange(0.3, 0.1).difference, 0.2);
  assert.equal(periodChange(120, 100).percent, 20);
  assert.equal(periodChange(100, 120).percent, -16.7);
  assert.equal(periodChange(100, 0).percent, null);
  assert.equal(periodChange(-10, -20).percent, null);
});
test("CSV labels demo records, keeps unpriced totals empty and protects formula-like fields", () => {
  const csv = insightsCsv(report, "THB", true);
  assert.ok(csv.startsWith('\ufeff"DEMO - SIMULATED PAYMENTS"'));
  assert.ok(csv.includes('"Estimated total value",\r\n'));
  assert.ok(csv.includes('"Discounts applied",7.5,7.5,0'));
  assert.ok(csv.includes('"Net sales less expenses",-10.4,-10.4,0'));
  assert.ok(csv.includes(`"' =RUN(""bad""), line"`));
  assert.ok(csv.includes(`"'@sum",1,2,100.15,15,5,120.15`));
  assert.ok(!insightsCsv(report, "THB", false).includes("DEMO"));
});
test("insights load uses the requested range and converts both expense decimals", async () => {
  const signal = new AbortController().signal;
  const request = { period: "custom", start: report.start, end: report.end };
  const { getReportInsights } = load("api/reportApi", {
    "./client": {
      api: {
        get: async (path, options) => {
          assert.equal(path, "/api/v1/reports/insights");
          assert.equal(options.params, request);
          assert.equal(options.signal, signal);
          return {
            data: {
              data: { summary: { expenses: "12.90" }, prior: { summary: { expenses: "13.20" } } },
            },
          };
        },
      },
    },
  });
  const actual = await getReportInsights(request, signal);
  assert.equal(actual.summary.expenses, 12.9);
  assert.equal(actual.prior.summary.expenses, 13.2);
});

const customers = {
  buyers: 3,
  firstTime: 1,
  returning: 2,
  previousBuyers: 2,
  retained: 1,
  retentionPercent: 50,
  linkedOrders: 4,
  unlinkedOrders: 1,
  linkedPercent: 80,
  linkedGross: 49,
};
const loyalty = {
  enrollments: 1,
  opening: 15,
  earned: 10,
  adjustments: -4,
  redeemed: 7,
  restored: 5,
  closing: 19,
  redemptions: 1,
  reversals: 1,
  rewards: [
    { name: '=Gift, "A"', redemptions: 1, reversals: 0, pointsSpent: 7 },
    { name: "Returned gift", redemptions: 0, reversals: 1, pointsSpent: -5 },
  ],
};
test("customer export uses the displayed period, safely quotes reward names and omits profile data", () => {
  const csv = insightsCsv(
    { ...report, customers: { ...customers, phone: "private contact" }, loyalty },
    "THB",
    true,
  );
  assert.ok(csv.includes('"Retention (%)",50\r\n'));
  assert.ok(csv.includes('"Linked orders (%)",80\r\n'));
  assert.ok(csv.includes('"Spent on rewards",-7\r\n'));
  assert.ok(csv.includes('"Closing balance",19\r\n'));
  assert.ok(csv.includes(`"'=Gift, ""A""",1,0,7`));
  assert.ok(csv.includes('"Returned gift",0,1,-5'));
  assert.ok(!csv.includes("private contact"));
  const empty = insightsCsv(
    { ...report, customers: { ...customers, retentionPercent: null, linkedPercent: null } },
    "THB",
    false,
  );
  assert.ok(empty.includes('"Retention (%)",\r\n'));
  assert.ok(empty.includes('"Linked orders (%)",\r\n'));
  assert.ok(!insightsCsv(report, "THB", false).includes("Customer activity"));
});

async function renderInsights(values) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const jsx = await import("react/jsx-runtime");
  const modules = {
    "react/jsx-runtime": jsx,
    "../../../utils/format": load("utils/format"),
    "../lib/reportInsights": load("features/admin/lib/reportInsights"),
  };
  const { outputText } = ts.transpileModule(
    readFileSync(
      new URL("../src/features/admin/components/CustomerInsights.tsx", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  );
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (name) => modules[name] });
  return renderToStaticMarkup(jsx.jsx(exports.CustomerInsights, values));
}

test("the report separates previous-period retention from all returning buyers and shows signed point changes", async () => {
  const html = await renderInsights({ customers, loyalty, prior: report.prior });
  assert.match(html, /2 returning/);
  assert.match(html, /50%/);
  assert.match(html, /1 of 2 buyers returned/);
  assert.match(html, /Spent on rewards<\/dt><dd>-7/);
  assert.match(html, /Restored from reversals<\/dt><dd>\+5/);
  assert.match(html, /Top 10 rewards/);
});
test("unlinked orders and missing comparison data never imply zero retention", async () => {
  const html = await renderInsights({
    customers: {
      ...customers,
      buyers: 0,
      firstTime: 0,
      returning: 0,
      linkedGross: 0,
      linkedOrders: 0,
      linkedPercent: 0,
      previousBuyers: 0,
      retained: 0,
      retentionPercent: null,
    },
    loyalty: { ...loyalty, rewards: [] },
    prior: report.prior,
  });
  assert.match(html, /No paid orders were linked/);
  assert.match(html, /No linked buyers in the previous period/);
  assert.doesNotMatch(html, /buyers returned|Top 10 rewards|NaN|undefined/);
});

const merchandiseRow = {
  name: "Runner",
  sku: "00123",
  sold: 2,
  restocked: 0,
  replacements: 0,
  netSales: 80,
  knownCost: 100,
  unknownUnits: 0,
  grossProfit: -20,
  marginPercent: -25,
};
const profitability = {
  merchandise: [
    merchandiseRow,
    {
      ...merchandiseRow,
      name: "Blank price",
      sku: "=SKU",
      knownCost: 0,
      unknownUnits: 2,
      grossProfit: null,
      marginPercent: null,
    },
    {
      ...merchandiseRow,
      name: "Positive",
      sku: "Paid",
      knownCost: 60,
      grossProfit: 20,
      marginPercent: 25,
    },
  ],
  recipes: [
    {
      name: "Rice",
      sku: null,
      ingredients: 2,
      missing: 0,
      price: 25,
      cost: 10,
      grossProfit: 15,
      marginPercent: 60,
    },
    {
      name: "Soup",
      sku: null,
      ingredients: 0,
      missing: 0,
      price: 30,
      cost: null,
      grossProfit: null,
      marginPercent: null,
    },
  ],
  supplierCosts: [
    {
      name: "Runner",
      sku: "00123",
      supplier: "@Supply",
      supplierId: "abc",
      receivedAt: "2026-01-21T18:00:00Z",
      previousAt: "2026-01-01T00:00:00Z",
      cost: 7.25,
      previousCost: 5,
      change: 2.25,
      percent: 45,
    },
  ],
  expenses: [
    { title: "=Rent", type: "OTHER", amount: 90.5, previous: 80, count: 1 },
    { title: "Stock", type: "INVENTORY", amount: 20, previous: 0, count: 1 },
    { title: "Old", type: "OTHER", amount: 0, previous: 20, count: 0 },
  ],
};
const profitReport = {
  ...report,
  profitability,
  summary: {
    ...summary,
    retail: { sales: 240, unknownUnits: 2, knownCost: 160, estimatedGrossProfit: null },
  },
};
const profitLib = load("features/admin/lib/profitability", {
  "../../../utils/format": load("utils/format"),
  "./reportInsights": load("features/admin/lib/reportInsights"),
});

test("profitability CSV preserves missing costs, signed values, timestamps and spreadsheet-safe labels", () => {
  const csv = insightsCsv(profitReport, "THB", true);
  assert.ok(csv.includes('"Runner","00123",2,0,0,80,100,0,-20,-25'));
  assert.ok(csv.includes(`"Blank price","'=SKU",2,0,0,80,0,2,,\r\n`));
  assert.ok(csv.includes('"Recipe estimates as of","2026-01-31T10:00:00Z"'));
  assert.ok(csv.includes('"Soup",,30,0,0,,,\r\n'));
  assert.ok(csv.includes(`"'@Supply","Runner"`));
  assert.ok(csv.includes(`"OTHER","'=Rent",1,90.5,80,10.5,13.1`));
  assert.ok(csv.includes('"INVENTORY","Stock",1,20,0,20,\r\n'));
  assert.ok(!csv.includes("supplierId"));
});

test("profitability review flags exceptions and does not divide by zero sales or absent prior amounts", () => {
  const { analyzeProfitability } = profitLib;
  const products = analyzeProfitability("merchandise", profitability, profitReport, "now");
  assert.match(products.summary, /Incomplete/);
  assert.equal(products.rows[0].flag, "Cost exceeds net sales");
  assert.equal(products.rows[1].fields[2][1], "—");
  assert.equal(products.rows[2].flag, null);
  const noBase = {
    ...profitReport,
    summary: { ...summary, net_sales: 0, retail: { sales: -10, estimatedGrossProfit: -4 } },
  };
  assert.doesNotMatch(
    analyzeProfitability("merchandise", profitability, noBase, "now").summary,
    /%/,
  );
  const expenses = analyzeProfitability(
    "expenses",
    { ...profitability, expenses: [{ ...profitability.expenses[0], previous: null }] },
    noBase,
    "now",
  );
  assert.doesNotMatch(expenses.summary, /%/);
  assert.equal(expenses.rows[0].flag, null);
  assert.equal(expenses.rows[0].fields[2][1], "—");
});

test("admin can filter margin warnings and switch between current recipes, receipt history and expenses", async () => {
  const { JSDOM } = await import("jsdom");
  const { installDialogDom } = await import("./helpers/sharedUi.mjs");
  const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
  const restore = installDialogDom(dom.window);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = await import("react");
  const jsx = await import("react/jsx-runtime");
  const { createRoot } = await import("react-dom/client");
  const modules = {
    react: React,
    "react/jsx-runtime": jsx,
    "react-router-dom": {
      Link: ({ to, children }) => React.createElement("a", { href: to }, children),
    },
    "../lib/profitability": profitLib,
  };
  const exports = {};
  const { outputText } = ts.transpileModule(
    readFileSync(
      new URL("../src/features/admin/components/ProfitabilityPanel.tsx", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  );
  vm.runInNewContext(outputText, { exports, require: (name) => modules[name] });
  const root = createRoot(document.querySelector("main"));
  const click = async (text) => {
    const button = [...document.querySelectorAll("button")].find((b) =>
      b.textContent.startsWith(text),
    );
    assert.ok(button, text);
    await React.act(async () => button.click());
  };
  try {
    await React.act(async () =>
      root.render(
        jsx.jsx(exports.ProfitabilityPanel, {
          data: profitability,
          report: profitReport,
          timestamp: "Current snapshot",
        }),
      ),
    );
    await React.act(async () => document.querySelector("summary").click());
    await click("Needs review · 2");
    assert.doesNotMatch(document.body.textContent, /Positive/);
    assert.match(document.body.textContent, /-25%/);
    await click("Recipes today");
    assert.match(document.body.textContent, /Current snapshot/);
    assert.match(document.body.textContent, /Recipe missing/);
    assert.match(document.body.textContent, /60%/);
    await click("Supplier costs");
    assert.match(document.body.textContent, /22 Jan 2026/);
    assert.equal(
      document.querySelector('a[href*="deliveries="]').getAttribute("href"),
      "/admin/suppliers?deliveries=abc",
    );
    await click("Expenses");
    assert.match(document.body.textContent, /110.4% of net sales/);
    assert.match(document.body.textContent, /Spending increased/);
    const field = document.querySelector("input");
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
        field,
        "Rent",
      );
      field.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    assert.match(document.body.textContent, /Rent/);
    assert.doesNotMatch(document.body.textContent, /New expense/);
  } finally {
    await React.act(async () => root.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    restore();
    dom.window.close();
  }
});

test("historical kitchen and usage views preserve incomplete periods, refunds and zero costs in CSV", () => {
  const dish = {
    name: "Stew",
    sku: null,
    units: 3,
    sales: 60,
    knownCost: 12,
    legacyUnits: 1,
    missingUnits: 1,
    grossProfit: null,
    marginPercent: null,
  };
  const history = {
    dishes: [dish],
    summary: {
      kitchen: dish,
      unallocatedRefunds: 3.25,
      usage: [{ kind: "WASTE", events: 2, missing: 1, knownCost: 4.5 }],
    },
    prior: {
      kitchen: { ...dish, missingUnits: 0, legacyUnits: 0, grossProfit: 48, marginPercent: 80 },
      unallocatedRefunds: 0,
      usage: [{ kind: "STAFF", events: 1, missing: 0, knownCost: 0 }],
    },
  };
  const data = { ...profitability, history };
  const analysis = (key) => profitLib.analyzeProfitability(key, data, profitReport, "now");
  assert.match(analysis("kitchen").rows[0].flag, /1 without history.*1 without recipe cost/);
  assert.equal(analysis("comparison").rows[0].fields[2][1], "—");
  assert.equal(analysis("comparison").rows[2].flag, "Review bill refunds");
  const waste = analysis("usage").rows.find((r) => r.name === "Ingredient waste");
  assert.equal(waste.fields[1][1], "—");
  assert.equal(waste.fields[3][1], "—");
  const csv = insightsCsv({ ...profitReport, profitability: data }, "THB", false);
  assert.ok(csv.includes('"Stew",,3,60,12,1,1,,\r\n'));
  assert.ok(csv.includes('"Selected","Ingredient waste",2,1,4.5,\r\n'));
  assert.ok(csv.includes('"Previous","Staff consumption",1,0,0,0'));
});
