import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://demo.example.test" });
globalThis.window = dom.window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const router = await import("react-router-dom");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
after(() => dom.window.close());

async function mount(readers) {
  const exports = {};
  const source = readFileSync(
    new URL("../src/features/admin/pages/DashboardPage.tsx", import.meta.url),
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "react-router-dom") return router;
      if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
      if (name.endsWith("/dashboardApi") || name.endsWith("/inventoryApi")) return readers;
      if (name.endsWith("/format")) return { formatCurrency: String };
      if (name.endsWith("/errors")) return { getErrorMessage: (_, fallback) => fallback };
      if (name === "react-hot-toast") return { __esModule: true, default: { error() {} } };
      if (name.includes("/shared/ui/")) return shared(name);
      throw Error(name);
    },
  });
  const root = createRoot(document.querySelector("main"));
  await React.act(async () =>
    root.render(
      React.createElement(router.MemoryRouter, {}, React.createElement(exports.DashboardPage)),
    ),
  );
  return {
    retry: async (name) => {
      const btn = document.querySelector('button[aria-label="' + name + '"]');
      assert.ok(btn, name);
      await React.act(async () => btn.click());
    },
    close: () => React.act(async () => root.unmount()),
  };
}

const summary = {
  todayRevenue: 100,
  todayOrders: 1,
  pendingOrders: 3,
  lowStockCount: 0,
  lowProductCount: 2,
};
test("dashboard distinguishes failed reads from empty data and retries each section independently", async () => {
  const reads = [0, 0, 0];
  const read = (i, data) => async () => {
    if (++reads[i] === 1) throw Error("offline");
    return data;
  };
  const view = await mount({
    getSummary: read(0, summary),
    getRecentOrders: read(1, []),
    listLowStock: read(2, []),
  });
  try {
    assert.doesNotMatch(document.body.textContent, /Ingredients stocked|No orders yet/);
    assert.equal(document.querySelectorAll('[role="alert"]').length, 3);
    await view.retry("Retry summary");
    assert.deepEqual(reads, [2, 1, 1]);
    assert.match(document.body.textContent, /Orders paid today/);
    assert.match(document.body.textContent, /Open orders/);
    assert.doesNotMatch(document.body.textContent, /awaiting prep|Dine-in/);
    await view.retry("Retry recent orders");
    assert.match(document.body.textContent, /No orders yet/);
    await view.retry("Retry ingredient alerts");
    assert.match(document.body.textContent, /Ingredients stocked/);
    assert.deepEqual(reads, [2, 2, 2]);
  } finally {
    await view.close();
  }
});

test("a slow ingredient check leaves product alerts and keyboard order navigation available", async () => {
  let finish;
  const view = await mount({
    getSummary: async () => summary,
    getRecentOrders: async () => [{ id: "a/b", orderNumber: "R12", status: "OPEN", amount: 100 }],
    listLowStock: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  try {
    assert.match(document.body.textContent, /2 products are low/);
    assert.ok(document.querySelector('a[href="/admin/order-detail?orderId=a%2Fb"]'));
    await React.act(async () =>
      finish([{ id: "i1", name: "Rice", minimum_stock: 2, current_stock: 1, unit: "kg" }]),
    );
    assert.match(document.body.textContent, /Rice/);
  } finally {
    await view.close();
  }
});
