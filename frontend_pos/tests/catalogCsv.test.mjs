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
    TextDecoder,
    Blob,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.includes("/shared/ui/")) return shared(name);
      if (name.endsWith("/utils/format")) return { formatCurrency: String };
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
const csv = load("utils/csv.ts");
const catalog = load("features/admin/catalog.ts");
const productStock = load("features/admin/lib/productStock.ts", { catalog });
const catalogCsv = load("features/admin/lib/catalogCsv.ts", { csv, productStock });
const format = {
  columns: [
    "category",
    "nameEn",
    "price",
    "sendToKitchen",
    "sku",
    "barcode",
    "stock",
    "initialStock",
    "isAvailable",
    "boxFee",
    "descriptionEn",
  ],
  required: ["category", "nameEn", "price", "sendToKitchen"],
  maxRows: 500,
  maxBytes: 524288,
};
const item = {
  category: { nameEn: "Shoes" },
  nameEn: 'Runner, "wide"',
  price: "42.50",
  sendToKitchen: false,
  sku: "R-38",
  barcode: "000123",
  stock: 0,
  initialStock: 9,
  isAvailable: false,
  hasStockTracking: true,
  descriptionEn: " =CMD()\nNew",
  onOrder: 2,
  updatedAt: "2026-12-01",
};
const file = (text) => ({
  size: text.length,
  arrayBuffer: async () => new TextEncoder().encode(text).buffer,
});
test("template follows API order and exports protect text, multiline quotes, zero stock and barcodes", async () => {
  const template = catalogCsv.catalogCsv(format);
  assert.equal(template, '\ufeff"' + format.columns.join('","') + '"\r\n');
  const data = catalogCsv.catalogCsv(format, [
    item,
    { ...item, hasStockTracking: false, boxFeeEnabled: true, boxFee: 0 },
  ]);
  assert.ok(data.startsWith(template));
  assert.ok(data.includes('"Runner, ""wide""",42.5,"false","R-38","000123",0,9,"false",,'));
  assert.ok(data.includes('"000123",,,"false",0,'));
  assert.ok(data.includes('"\' =CMD()\nNew"'));
  assert.ok(catalogCsv.inventoryCsv([item]).includes('"000123",0,9,2,7,"empty","false"'));
  assert.equal(await catalogCsv.readCatalogFile(file(data), format), data.slice(1));
  await assert.rejects(catalogCsv.readCatalogFile({ size: format.maxBytes + 1 }, format), /KiB/);
  await assert.rejects(
    catalogCsv.readCatalogFile(
      { size: 1, arrayBuffer: async () => new Uint8Array([0xff]).buffer },
      format,
    ),
    /UTF-8/,
  );
});

async function mount(role, post) {
  const downloads = [];
  let reloads = 0;
  const response = (data) => ({ data: { data } });
  const api = {
    get: async (path) => {
      assert.equal(path, "/api/v1/catalog/csv");
      return response(format);
    },
    post: async (path, body) => response(await post(path, body)),
  };
  const { CatalogCsvTools } = load("features/admin/components/CatalogCsvDialog.tsx", {
    catalogCsv,
    catalogCsvApi: load("api/catalogCsvApi.ts", { client: { api } }),
    authStore: { useAuthStore: (select) => select({ user: { role } }) },
    runtime: { deployment: { demoMode: true } },
    fileDownload: {
      saveBlobAsFile: async (blob, name) => downloads.push([name, await blob.text()]),
    },
    menuApi: { listMenuAdmin: async () => [item] },
    productStockApi: { listTrackedProducts: async () => [item] },
  });
  const root = createRoot(document.querySelector("main"));
  await act(() =>
    root.render(
      React.createElement(CatalogCsvTools, {
        onImported: async () => {
          reloads++;
        },
      }),
    ),
  );
  if (role === "ADMIN") await click("Import / export");
  return { downloads, reloads: () => reloads, close: () => act(() => root.unmount()) };
}
async function choose(text) {
  const input = document.querySelector('input[type="file"]');
  Object.defineProperty(input, "files", { configurable: true, value: [file(text)] });
  await act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
}
const token = { id: "preview-id", proof: "review" };
const plan = {
  total: 1,
  rows: [{ ...item, category: "Shoes", name: "Runner", line: 2, boxFee: null }],
  issues: [],
  newCategories: ["Shoes"],
  preview: token,
};
const content = () => document.body.textContent;

test("admin-only tools download fresh files and prevent importing a changed or invalid preview", async () => {
  const waiter = await mount("WAITER");
  assert.doesNotMatch(content(), /Import \/ export/);
  await waiter.close();
  const screen = await mount("ADMIN", (path, body) => {
    assert.equal(path, "/api/v1/catalog/csv/preview");
    if (body.createCategories) return plan;
    return { ...plan, preview: null, issues: [{ line: 2, errors: ["Missing category"] }] };
  });
  try {
    await click("Download template");
    await click("Export catalog");
    await click("Export inventory");
    assert.deepEqual(
      screen.downloads.map((row) => row[0]),
      ["DEMO_catalog-template.csv", "DEMO_catalog.csv", "DEMO_inventory.csv"],
    );
    assert.match(screen.downloads[1][1], /000123/);
    assert.match(screen.downloads[2][1], /onOrder/);
    await choose("first");
    await click("Preview file");
    assert.match(content(), /Line 2 · Missing category/);
    assert.doesNotMatch(content(), /Import 1 item/);
    await click("Download errors");
    assert.match(screen.downloads[3][1], /2,"Missing category"/);
    const toggle = () => act(() => document.querySelector('input[type="checkbox"]').click());
    await toggle();
    assert.doesNotMatch(content(), /Missing category/);
    await click("Preview file");
    assert.match(content(), /Stock 0 · Target 9/);
    assert.match(content(), /Import 1 item/);
    await toggle();
    assert.doesNotMatch(content(), /Import 1 item/);
    await toggle();
    await click("Preview file");
    await choose("second");
    assert.doesNotMatch(content(), /Import 1 item/);
    assert.equal(screen.reloads(), 0);
  } finally {
    await screen.close();
  }
});

test("stale imports need a new preview and uncertain responses retry the same approved bytes once", async () => {
  const submitted = [];
  const screen = await mount("ADMIN", (path, body) => {
    if (path.endsWith("/preview")) return plan;
    assert.equal(path, "/api/v1/catalog/csv/import");
    submitted.push(JSON.stringify(body));
    if (submitted.length === 1) throw { response: { status: 409 }, message: "Preview expired" };
    if (submitted.length === 2) throw Error("Connection lost");
    return { duplicate: true, summary: { items: 1, tracked: 1, categories: 1 } };
  });
  try {
    await choose("exact bytes");
    await click("Preview file");
    await click("Import 1 item");
    assert.match(content(), /Preview expired/);
    assert.doesNotMatch(content(), /Import 1 item/);
    await click("Preview file");
    await click("Import 1 item");
    assert.match(content(), /Connection lost/);
    await click("Import 1 item");
    assert.equal(submitted[1], submitted[2]);
    assert.deepEqual(JSON.parse(submitted[2]), {
      csv: "exact bytes",
      createCategories: false,
      preview: token,
    });
    assert.match(content(), /Already imported/);
    assert.equal(screen.reloads(), 1);
  } finally {
    await screen.close();
  }
});
