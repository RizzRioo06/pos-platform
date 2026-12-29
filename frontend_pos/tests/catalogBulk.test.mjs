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
      if (name.endsWith("/utils/format")) return { CURRENCY_CODE: "THB" };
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
const catalog = load("features/admin/catalog.ts");
const amounts = load("shared/amounts.ts");
const imageUpload = load("shared/imageUpload.ts");
const catalogBulk = load("features/admin/lib/catalogBulk.ts", { catalog, amounts, imageUpload });
const { matchesCatalog, defaultFilters, buildBulkInput, matchPhotos } = catalogBulk;
const item = {
  id: "1",
  nameEn: "Trail",
  sku: "TRAIL.38",
  price: "12.50",
  productCode: "TRAIL",
  isActive: true,
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const items = [
  item,
  { ...item, id: "2", sku: "TRAIL.39", imageUrl: "/uploads/images/existing.png" },
];
const photo = (name) => new File(["photo"], name, { type: "image/png" });

test("catalog filters intersect missing fields, inclusive decimal prices, variants and archive status", () => {
  const filters = {
    ...defaultFilters,
    min: "12.50",
    max: "12.50",
    variant: "variants",
    missingImage: true,
    missingBarcode: true,
  };
  assert.equal(matchesCatalog(item, filters), true);
  for (const value of [
    { price: 13 },
    { price: "12.49" },
    { productCode: null },
    { isActive: false },
    { imageUrl: "IMG" },
    { barcode: "123" },
  ])
    assert.equal(matchesCatalog({ ...item, ...value }, filters), false);
  assert.equal(matchesCatalog({ ...item, isActive: false }, { ...filters, archived: true }), true);
  assert.equal(matchesCatalog(item, { ...filters, missingSku: true }), false);
});

test("match photos by complete SKU independent of order, refuse ambiguous or invalid files", async () => {
  const files = [photo("trail.39.png"), photo("TRAIL.38.png")];
  const { input } = await buildBulkInput(items, { kind: "images", files });
  assert.equal(input.items[0].id, "2");
  assert.equal(input.items[1].id, "1");
  assert.equal(input.items[0].updatedAt, item.updatedAt);
  assert.equal(matchPhotos(items, files.slice(1))[0].id, item.id);
  for (const values of [
    [],
    [files[0], files[0]],
    [photo("other.png")],
    [photo("trail.39")],
    [new File(["data"], "trail.39.png", { type: "text/plain" })],
    Array(21).fill(files[0]),
  ])
    assert.throws(() => matchPhotos(items, values));
  for (const value of ["", "1.1", "-1", "2147483648"])
    await assert.rejects(buildBulkInput(items, { kind: "track", value }), /quantity/);
  for (const value of ["", "0", "0.123", "-5"])
    await assert.rejects(buildBulkInput(items, { kind: "price", value }), /amount/);
  await assert.rejects(buildBulkInput(Array(501).fill(item), { kind: "archive" }), /500/);
});

const plan = {
  changed: 1,
  rows: [
    {
      id: item.id,
      name: item.nameEn,
      sku: item.sku,
      before: "12.50",
      after: "13.13",
      changed: true,
      issue: null,
    },
  ],
  preview: { id: "test-review", proof: "test" },
};
async function mount(post, selected = [item]) {
  const api = { post: async (path, payload) => ({ data: { data: await post(path, payload) } }) };
  const messages = [];
  const { CatalogBulkDialog } = load("features/admin/components/CatalogBulkDialog.tsx", {
    "react-hot-toast": { __esModule: true, default: { success: (value) => messages.push(value) } },
    catalogBulkApi: load("api/catalogBulkApi.ts", { client: { api } }),
    catalogBulk,
    imageUpload,
    client: { API_BASE_URL: "https://shop.example.test" },
  });
  const root = createRoot(document.querySelector("main"));
  let refreshed = 0;
  await act(() =>
    root.render(
      React.createElement(CatalogBulkDialog, {
        selected,
        categories: [],
        onClose: () => {},
        onRefresh: async () => {
          refreshed++;
        },
      }),
    ),
  );
  return { messages, refreshed: () => refreshed, close: () => act(() => root.unmount()) };
}
const change = async (el, value) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
const body = () => document.body.textContent;
test("bulk price requires explicit review, back discards approval and retry reuses the same payload", async () => {
  const requests = [];
  const screen = await mount((path, payload) => {
    requests.push({ path, payload });
    if (path.endsWith("/preview")) return plan;
    if (requests.length === 3) throw Error("Connection lost");
    return { duplicate: true, count: 1 };
  });
  try {
    await click("Preview changes");
    assert.match(body(), /positive amount/);
    assert.equal(requests.length, 0);
    await change(document.querySelector("input"), "5");
    await click("Preview changes");
    assert.match(body(), /13.13/);
    assert.equal(requests.length, 1);
    await click("Back");
    assert.doesNotMatch(body(), /Apply changes/);
    await change(document.querySelector("input"), "6");
    await click("Preview changes");
    await click("Apply changes");
    assert.match(body(), /Connection lost/);
    await click("Apply changes");
    assert.equal(requests[2].payload.input.action.value, 6);
    assert.equal(requests[2].payload.preview.id, plan.preview.id);
    assert.deepEqual(requests[2].payload, requests[3].payload);
    assert.equal(screen.refreshed(), 1);
    assert.match(screen.messages[0], /Already applied/);
  } finally {
    await screen.close();
  }
});
test("blocked restores cannot be applied and conflicting edits offer a reload", async () => {
  let previews = 0;
  const screen = await mount(
    (path, input) => {
      assert.ok(path.endsWith("/preview"));
      assert.equal(input.action.kind, "restore");
      if (++previews === 1)
        return {
          ...plan,
          preview: null,
          rows: [{ ...plan.rows[0], issue: "Restore the category first." }],
        };
      throw { response: { status: 409 }, message: "Stale selection" };
    },
    [{ ...item, isActive: false }],
  );
  try {
    assert.equal(document.querySelector("select"), null);
    await click("Preview changes");
    assert.match(body(), /Restore the category first/);
    await click("Apply changes");
    assert.equal(previews, 1);
    await click("Back");
    await click("Preview changes");
    assert.match(body(), /Stale selection/);
    await click("Reload catalog");
    assert.equal(screen.refreshed(), 1);
  } finally {
    await screen.close();
  }
});
test("image review shows only the matching SKU and sends the approved file on confirmation", async () => {
  const calls = [];
  const screen = await mount((path, payload) => {
    calls.push(payload);
    return path.endsWith("/preview")
      ? { ...plan, rows: [{ ...plan.rows[0], after: "trail.38.png", before: "No photo" }] }
      : { duplicate: false, count: 1 };
  }, items);
  try {
    await change(document.querySelector("select"), "images");
    const input = document.querySelector("input[type=file]");
    Object.defineProperty(input, "files", { configurable: true, value: [photo("trail.38.png")] });
    await act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
    await click("Preview changes");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].items.length, 1);
    assert.match(body(), /1 to change · 1 unchanged/);
    assert.ok(document.querySelector('img[alt="trail.38.png"]'));
    await click("Apply changes");
    assert.equal(calls[1].get("images").name, "trail.38.png");
    assert.equal(JSON.parse(calls[1].get("review")).input.items[0].id, item.id);
    assert.equal(screen.refreshed(), 1);
  } finally {
    await screen.close();
  }
});

test("uncoded restaurant selections explain how to add photos without sending an empty batch", async () => {
  const screen = await mount(
    () => assert.fail("No request expected"),
    [
      { ...item, sku: null },
      { ...item, id: "2", sku: "CODE/2" },
    ],
  );
  try {
    await change(document.querySelector("select"), "images");
    assert.match(body(), /0 of 2 selected items can match/);
    assert.equal(document.querySelector("input[type=file]"), null);
    await click("Preview changes");
    assert.match(body(), /open Edit/);
  } finally {
    await screen.close();
  }
});
