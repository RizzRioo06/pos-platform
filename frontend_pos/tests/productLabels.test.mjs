import JsBarcode from "jsbarcode";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
after(async () => {
  // Allow Radix to dispatch its deferred focus restoration before removing the DOM.
  await new Promise((resolve) => window.setTimeout(resolve, 10));
  restore();
  dom.window.close();
});

function load(file, modules = {}) {
  const exports = {};
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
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
    FormData,
    URL,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.endsWith("/ImageWithFallback")) return { ImageWithFallback: "img" };
      if (name.includes("/shared/ui/")) return shared(name);
      if (name.endsWith("/utils/format")) return load("utils/format.ts");
      if (name.endsWith("/utils/errors")) return { getErrorMessage: (err) => err.message };
      const key = name.split("/").at(-1);
      if (Object.hasOwn(modules, key)) return modules[key];
      throw Error("Unknown dependency " + name);
    },
  });
  return exports;
}

const act = async (fn) =>
  React.act(async () => {
    await fn();
  });
const click = async (label) => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    b.textContent.trim().startsWith(label),
  );
  assert.ok(button, "Expected " + label);
  await act(() => button.click());
};
const reportTables = load("features/admin/lib/reportTables.ts");
const productLabels = load("features/admin/lib/productLabels.ts", {
  reportTables,
  jsbarcode: JsBarcode,
});
const { labelRows, labelSummary, labelDocument, labelsCurrent, barcodeSymbol } = productLabels;
const { findScannedItem } = load("features/admin/manualOrder.ts", {
  legacyBoxFee: load("shared/legacyBoxFee.ts"),
});
const item = {
  id: "shoe",
  nameEn: "Trail · 38",
  nameTh: "รองเท้า",
  nameMy: "ဖိနပ်",
  sku: "SHOE.38",
  barcode: "000123",
  isActive: true,
  isAvailable: true,
  price: "10.50",
  updatedAt: "2026-12-01T00:00:00.000Z",
};
const options = {
  media: "labelsA4",
  first: 1,
  source: "auto",
  language: "nameEn",
  sku: true,
  price: true,
  demo: true,
};
const rowsFor = (items, patch = {}, counts = {}) =>
  labelRows(items, counts, { ...options, ...patch });
test("Code 128 preserves leading zeros, uses white margins and resolves the exact register item", () => {
  const svg = barcodeSymbol(item.barcode, 46, 11);
  const width = Number(svg.match(/viewBox="0 0 (\d+) 1"/)[1]);
  const bits = Array(width).fill("0");
  for (const run of svg.matchAll(/M(\d+) 0h(\d+)v1h-(\d+)Z/g)) {
    assert.equal(run[2], run[3]);
    bits.fill("1", Number(run[1]), Number(run[1]) + Number(run[2]));
  }
  // Numeric pairs 00 01 23, including start C, checksum, stop and ten modules each side.
  assert.equal(
    bits.join(""),
    "0000000000" +
      "11010011100110110011001100110110011101101110100001101001100011101011" +
      "0000000000",
  );
  for (const row of rowsFor([
    item,
    { ...item, id: "2", barcode: null, sku: "SHOE-39" },
    { ...item, id: "3", barcode: "P0000012345", sku: null },
  ]))
    assert.equal(findScannedItem([row.item], row.code).id, row.item.id);
  assert.equal(rowsFor([item], { source: "sku" })[0].code, item.sku);
  assert.throws(() => barcodeSymbol("<script>", 46, 10), /Unsupported/);
});
test("A4 placement respects used slots, roll pages, multilingual names and safe text", () => {
  const dangerous = { ...item, nameEn: '<img src=x onerror="run()"> & Tea' };
  const settings = { ...options, first: 24 };
  const rows = rowsFor([dangerous], settings, { shoe: "2" });
  const doc = new JSDOM(labelDocument(rows, settings)).window.document;
  assert.equal(doc.querySelectorAll("section").length, 2);
  const labels = doc.querySelectorAll("article");
  assert.equal(labels.length, 2);
  assert.equal(labels[0].parentElement.style.left, "132mm");
  assert.equal(labels[1].parentElement.style.top, "0mm");
  assert.equal(labels[0].querySelector("header").textContent, dangerous.nameEn);
  assert.equal(doc.querySelector("script,img"), null);
  assert.match(labels[0].textContent, /DEMO · SHOE.38THB 10.50000123/);
  for (const media of ["label50", "label70"]) {
    const cfg = { ...options, media, price: false, sku: false, language: "nameTh", demo: false };
    const roll = rowsFor([item], cfg, { shoe: "3" });
    assert.equal(labelSummary(roll, cfg).pages, 3);
    const html = labelDocument(roll, cfg);
    assert.equal(html.match(/<section>/g).length, 3);
    assert.match(html, /รองเท้า/);
    assert.doesNotMatch(html, /THB|DEMO|SHOE.38/);
  }
});
test("invalid, too dense, archived or missing codes block printing without truncation", () => {
  const empty = { ...item, id: "empty", sku: null, barcode: null };
  for (const r of [empty, { ...item, isActive: false }, { ...item, barcode: "X".repeat(80) }]) {
    assert.throws(() => labelDocument(rowsFor([r]), options), /review/);
  }
  for (const count of ["", "-1", "2.5", "0", "501", "1e2"]) {
    assert.ok(labelSummary(rowsFor([item], {}, { shoe: count }), options).issue);
  }
  const rows = rowsFor([item, empty], {}, { shoe: "500", empty: "0" });
  assert.equal(labelSummary(rows, options).pages, 21);
  assert.equal(labelSummary(rows, options).issue, "");
  assert.ok(labelSummary(rows, { ...options, first: 25 }).issue);
  assert.equal(labelsCurrent(rows, [item]), true);
  for (const next of [
    [],
    [{ ...item, price: 30 }],
    [{ ...item, sku: null }],
    [{ ...item, barcode: "123" }],
    [{ ...item, isActive: false }],
    [{ ...item, updatedAt: "new" }],
  ])
    assert.equal(labelsCurrent(rows, next), false);
});
test("Android label formats pass through to the native print dialog and QR jobs retain their defaults", async () => {
  const calls = [];
  const nativeDocumentPrinter = load("utils/nativeDocumentPrinter.ts", {
    runtime: { deployment: { apiUrl: "https://shop.example.test" } },
    core: {
      Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" },
      registerPlugin: () => ({
        printHtml: async (parameters) => {
          calls.push(parameters);
          return { opened: true };
        },
      }),
    },
  });
  const { printProductLabels } = load("features/admin/lib/printProductLabels.ts", {
    nativeDocumentPrinter,
  });
  for (const media of ["labelsA4", "label50", "label70"]) await printProductLabels("labels", media);
  await nativeDocumentPrinter.printNativeHtmlDocument("qr", "QR");
  assert.deepEqual(
    calls.map((c) => c.media),
    ["labelsA4", "label50", "label70", undefined],
  );
  assert.ok(!Object.hasOwn(calls[3], "media"));
});
async function mount(selected) {
  let latest = selected.slice();
  const calls = [],
    prints = [];
  const api = {
    post: async (path, payload) => {
      calls.push({ path, payload });
      if (path.endsWith("preview"))
        return {
          data: {
            data: {
              changed: 1,
              preview: { id: "signed" },
              rows: [
                {
                  id: "shoe",
                  changed: true,
                  name: item.nameEn,
                  before: "No barcode",
                  after: "P0000012345",
                },
              ],
            },
          },
        };
      latest = [{ ...item, barcode: "P0000012345", updatedAt: "new" }];
      return { data: { data: { count: 1, duplicate: false } } };
    },
  };
  const catalogBulkApi = load("api/catalogBulkApi.ts", { client: { api } });
  const catalogBulk = load("features/admin/lib/catalogBulk.ts", {
    catalog: load("features/admin/catalog.ts"),
    amounts: load("shared/amounts.ts"),
    imageUpload: {},
  });
  const CatalogBulkDialog = load("features/admin/components/CatalogBulkDialog.tsx", {
    catalogBulkApi,
    catalogBulk,
    "react-hot-toast": {},
    client: {},
    imageUpload: {},
  });
  const { ProductLabelsDialog } = load("features/admin/components/ProductLabelsDialog.tsx", {
    catalogBulkApi,
    catalogBulk,
    CatalogBulkDialog,
    productLabels,
    runtime: { deployment: { demoMode: true } },
    menuApi: { listMenuAdmin: async () => latest },
    printProductLabels: { printProductLabels: async (html, media) => prints.push({ html, media }) },
  });
  const root = createRoot(document.querySelector("main"));
  await act(() =>
    root.render(
      React.createElement(ProductLabelsDialog, {
        language: "EN",
        selected,
        onCatalog() {},
        onClose() {},
      }),
    ),
  );
  return {
    calls,
    prints,
    replace: (items) => {
      latest = items;
    },
    close: () => act(() => root.unmount()),
  };
}
test("admins must review generated codes, save, then explicitly print refreshed labels", async () => {
  const screen = await mount([{ ...item, sku: null, barcode: null }]);
  try {
    await click("Print labels");
    assert.equal(screen.prints.length, 0);
    await click("Generate missing");
    assert.match(document.body.textContent, /P0000012345/);
    assert.equal(screen.calls.length, 1);
    assert.equal(screen.calls[0].payload.action.kind, "barcodes");
    await click("Back");
    assert.equal(screen.calls.length, 1);
    await click("Generate missing");
    await click("Save barcodes");
    assert.equal(screen.calls[2].payload.preview.id, "signed");
    assert.equal(screen.prints.length, 0);
    await click("Print labels");
    assert.match(screen.prints[0].html, /P0000012345/);
    assert.equal(screen.prints[0].media, "labelsA4");
  } finally {
    await screen.close();
  }
});
test("printing an existing SKU is read-only and a stale price needs a new review", async () => {
  const screen = await mount([item]);
  try {
    screen.replace([{ ...item, price: 22 }]);
    await click("Print labels");
    assert.equal(screen.prints.length, 0);
    assert.match(document.body.textContent, /selected item changed/);
    await click("Reload catalog");
    await click("Print labels");
    assert.match(screen.prints[0].html, /THB 22.00/);
    assert.equal(screen.calls.length, 0);
  } finally {
    await screen.close();
  }
});
