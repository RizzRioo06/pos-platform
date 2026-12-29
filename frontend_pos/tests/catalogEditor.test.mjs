import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<main></main>", { url: "https://demo.example.test" });
globalThis.window = dom.window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
after(() => dom.window.close());

function load(file, modules = {}) {
  const exports = {};
  const code = ts.transpileModule(
    readFileSync(new URL("../src/features/admin/" + file, import.meta.url), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  vm.runInNewContext(code, {
    exports,
    window,
    document,
    AbortController,
    fetch: modules.fetch,
    console,
    URL,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
      const key = name.split("/").at(-1);
      if (Object.hasOwn(modules, key)) return modules[key];
      throw Error("Missing dependency " + name);
    },
  });
  return exports;
}
const catalog = load("catalog.ts");
const editor = load("catalogEditor.ts", { catalog, amounts: load("../../shared/amounts.ts") });
const shoe = Object.freeze({
  id: "source",
  categoryId: "footwear",
  nameEn: "Cove · Blue / 38",
  nameTh: "รองเท้า · Blue / 38",
  nameMy: "ဖိနပ် · Blue / 38",
  sku: "COVE-38",
  barcode: "001238",
  productCode: "COVE",
  variantColor: "Blue",
  variantSize: "38",
  hasStockTracking: true,
  stock: 8,
  initialStock: 12,
  sendToKitchen: false,
  imageUrl: "/uploads/images/blue.png",
  price: 1200,
  isAvailable: true,
  isActive: true,
});

test("new forms keep shop fees and kitchen defaults until the explicit product shortcut", () => {
  const form = editor.newCatalogForm("drinks", 5);
  form.nameEn = "Soda";
  form.price = "20";
  form.boxFeeEnabled = true;
  const stock = editor.stockedProduct(form);
  assert.equal(stock.codes.sendToKitchen, false);
  assert.equal(stock.hasStockTracking, true);
  assert.equal(stock.nameEn, "Soda");
  assert.equal(stock.boxFeeEnabled, false);
  assert.equal(form.codes.sendToKitchen, true);
  assert.equal(form.hasStockTracking, false);
  assert.equal(form.boxFeeEnabled, true);
  assert.equal(editor.menuPayload(form, null).boxFee, 5);
  assert.equal(editor.catalogIssue(form, []), null);
});

test("only eligible retail rows can start a clean sibling draft", () => {
  for (const override of [
    { productCode: null },
    { sku: "" },
    { sendToKitchen: true },
    { sendToKitchen: undefined },
    { hasStockTracking: false },
    { isActive: false },
    { isDailyItem: true },
  ]) {
    assert.throws(() => editor.newVariantForm({ ...shoe, ...override }), /tracked retail/);
  }
  const sibling = editor.newVariantForm({
    ...shoe,
    allowAddOns: true,
    assignedAddOns: [{ id: "old" }],
  });
  assert.equal(sibling.nameEn, "Cove");
  assert.equal(sibling.nameTh, "รองเท้า");
  assert.equal(sibling.nameMy, "ဖိနပ်");
  assert.equal(sibling.codes.productCode, "COVE");
  assert.equal(sibling.allowAddOns, false);
  assert.equal(sibling.addOnIds.length, 0);
  for (const key of ["variantSize", "variantColor", "sku", "barcode"])
    assert.equal(sibling.codes[key], "");
  assert.equal(sibling.stock, null);
  assert.equal(sibling.initialStock, null);
  assert.equal(editor.variantLabel("Cove · Blue / 38", "Blue", "38"), shoe.nameEn);
});

test("validation rejects inconsistent variant fields, duplicate codes, invalid prices and count overflow", () => {
  const form = editor.editCatalogForm(shoe);
  assert.equal(editor.catalogIssue(form, [shoe], shoe.id), null);
  const issue = (codes, fields = {}) =>
    editor.catalogIssue({ ...form, ...fields, codes: { ...form.codes, ...codes } }, []);
  assert.match(issue({ sku: "" }), /SKU/);
  assert.match(issue({ barcode: "007!" }), /Barcode/);
  assert.match(issue({ productCode: "" }), /product code/);
  assert.match(issue({ variantSize: "", variantColor: "" }), /size or color/);
  assert.match(issue({}, { hasStockTracking: false }), /stock tracking/);
  for (const price of ["Infinity", "NaN", "-2", "0", "9.001", "100000000"])
    assert.match(issue({}, { price }), /price/);
  for (const stock of [null, -1, 1.2, 2147483648]) assert.match(issue({}, { stock }), /quantities/);
  for (const codes of [{ sku: "001238" }, { barcode: " cove-38 " }]) {
    assert.match(
      editor.catalogIssue(
        { ...form, codes: { ...form.codes, sku: "NEW", barcode: "", ...codes } },
        [shoe],
      ),
      /SKU or barcode/,
    );
  }
});

test("editing price preserves inventory and existing add-on and modifier assignments", () => {
  const form = editor.editCatalogForm({
    ...shoe,
    assignedAddOns: [{ id: "one" }],
    assignedModifierGroups: [
      { id: "a" },
      { modifierGroup: { id: "b" } },
      { id: "inactive", isActive: false },
    ],
  });
  assert.equal(form.nameEn, "Cove");
  assert.deepEqual([...form.addOnIds], ["one"]);
  assert.deepEqual([...form.modifierGroupIds], ["a", "b"]);
  const priceOnly = editor.menuPayload({ ...form, price: "950" }, shoe);
  assert.equal(priceOnly.price, 950);
  for (const key of ["stock", "initialStock", "expectedStock", "hasStockTracking", "imageUrl"])
    assert.ok(!(key in priceOnly));
  const change = editor.menuPayload({ ...form, stock: 0 }, shoe);
  assert.equal(change.expectedStock, 8);
  assert.equal(change.stock, 0);
});

const empty = () => null;
const router = { useSearchParams: () => [new URLSearchParams(), () => {}], Link: "a" };
const productFields = load("components/CatalogProductFields.tsx", {
  catalog,
  catalogEditor: editor,
  "react-router-dom": router,
  StockInputs: load("../../shared/ui/StockInputs.tsx"),
});
const flush = (fn) =>
  React.act(async () => {
    await fn();
  });
const click = (button) => flush(() => button.click());
function input(control, text) {
  return flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
      control,
      text,
    );
    control.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
async function mount(viewMode, stockedProductDefault = false, role = "ADMIN") {
  const writes = [],
    errors = [];
  const api = {
    listMenuAdmin: async () => {
      assert.equal(role, "ADMIN");
      return [shoe];
    },
    listMenu: async () => {
      assert.equal(role, "WAITER");
      return [shoe];
    },
    getMenuDetails: async () => shoe,
    createMenu: async (payload) => {
      writes.push(payload);
      return { ...payload, id: "new", isAvailable: true };
    },
    updateMenu: () => assert.fail("A variant must not update its source"),
  };
  const { MenuPage } = load("pages/MenuPage.tsx", {
    catalog,
    catalogEditor: editor,
    CatalogProductFields: productFields,
    CatalogCsvDialog: { CatalogCsvTools: empty },
    ProductLabelsDialog: { ProductLabelsDialog: empty },
    CatalogBulkDialog: { CatalogBulkDialog: empty },
    CatalogFilters: { MoreCatalogFilters: empty },
    catalogBulk: load("lib/catalogBulk.ts", {
      catalog,
      imageUpload: {},
      amounts: load("../../shared/amounts.ts"),
    }),
    "react-router-dom": router,
    "react-hot-toast": {
      __esModule: true,
      default: { error: (message) => errors.push(message), success() {} },
    },
    client: { API_BASE_URL: "https://api.example.test" },
    authStore: { useAuthStore: (select) => select({ user: { role } }) },
    menuApi: api,
    addonApi: { listAddOns: async () => [] },
    modifierApi: { listModifierGroups: async () => [] },
    categoryApi: { listCategories: async () => [{ id: shoe.categoryId, nameEn: "Footwear" }] },
    settingsApi: {
      getOrderingSettings: async () => ({ settings: { defaultBoxFee: 5, stockedProductDefault } }),
    },
    LanguageContext: { useLanguage: () => ({ language: "EN" }) },
    menuViewPreference: { useMenuViewPreference: () => [viewMode, () => {}] },
    shopBrand: { useCatalogTerms: () => ({ item: "Product", catalog: "Products" }) },
    format: { CURRENCY_CODE: "THB", formatCurrency: String },
    errors: { getErrorMessage: String },
    BrandImage: { BrandImage: empty },
    ImageWithFallback: { ImageWithFallback: empty },
    ConfirmDialog: { ConfirmDialog: empty },
    ReceiveStockDialog: { ReceiveStockDialog: empty },
    EmptyState: { EmptyState: empty },
    Button: { Button: "button" },
    Skeleton: { Skeleton: empty },
    MenuViewToggle: { MenuViewToggle: empty },
    MultiSelectDropdown: { MultiSelectDropdown: empty },
    imageUpload: {},
    uploadApi: {},
    dailyMenuApi: {},
    validators: {},
  });
  const root = createRoot(document.querySelector("main"));
  await flush(() => root.render(React.createElement(MenuPage)));
  return { writes, errors, api, close: () => flush(() => root.unmount()) };
}
const button = (text) =>
  [...document.querySelectorAll("button")].find((node) => node.textContent.trim() === text);
const code = (name) =>
  [...document.querySelectorAll("label")]
    .find((node) => node.textContent.trim() === name)
    ?.querySelector("input");

for (const mode of ["grid", "list"]) {
  test(mode + " lets waiters search current products without admin actions", async () => {
    const view = await mount(mode, false, "WAITER");
    try {
      assert.match(document.body.textContent, /Cove · Blue/);
      assert.match(document.body.textContent, /Stock: 8/);
      for (const label of ["Edit", "Archive", "+ Add variant", "Add Product", "Receive stock"])
        assert.equal(button(label), undefined);
      assert.equal(button("Available").disabled, true);
      assert.equal(document.querySelector('input[type="checkbox"]'), null);
      const search = document.querySelector("input");
      await input(search, "no-such-code");
      assert.doesNotMatch(document.body.textContent, /Cove · Blue/);
      await input(search, shoe.barcode);
      assert.match(document.body.textContent, /Cove · Blue/);
      assert.deepEqual(view.writes, []);
    } finally {
      await view.close();
    }
  });

  test(mode + " creates a new size without reusing stock or overwriting the source", async () => {
    const view = await mount(mode);
    try {
      await click(button("+ Add variant"));
      assert.equal(code("Product code").readOnly, true);
      assert.equal(code("Product code").value, "COVE");
      await input(code("SKU"), "COVE-39");
      await input(code("Barcode"), "000039");
      await input(code("Color"), "blue");
      await input(code("Size"), "38");
      await input(document.querySelector('[aria-label="Current stock"]'), "0");
      await input(document.querySelector('[aria-label="Restock target"]'), "4");
      await click(button("Save"));
      assert.match(view.errors.at(-1), /size and color already exist/);
      assert.equal(view.writes.length, 0);
      await input(code("Size"), "39");
      assert.ok(document.body.textContent.includes("Cove · blue / 39"));
      await click(button("Save"));
      assert.equal(view.writes.length, 1);
      const [payload] = view.writes;
      assert.equal(payload.stock, 0);
      assert.equal(payload.initialStock, 4);
      assert.equal(payload.nameEn, "Cove");
      assert.equal(payload.variantSize, "39");
      assert.equal(payload.barcode, "000039");
      assert.equal(payload.sendToKitchen, false);
      assert.equal(payload.price, 1200);
      assert.equal(payload.categoryId, "footwear");
      assert.ok(!("expectedStock" in payload));
      assert.ok(!("imageUrl" in payload));
    } finally {
      await view.close();
    }
  });
}

test("the saved catalog choice preselects a stocked product and allows a per-item override", async () => {
  const view = await mount("list", true);
  try {
    await click(button("Add Product"));
    assert.equal(document.querySelector('[role="switch"]').getAttribute("aria-checked"), "true");
    assert.equal(code("Send to kitchen").checked, false);
    assert.equal(code("SKU").value, "");
    await click(code("Send to kitchen"));
    assert.equal(code("Send to kitchen").checked, true);
    assert.equal(view.writes.length, 0);
  } finally {
    await view.close();
  }
});

test("a late edit response never replaces a new stocked product", async () => {
  const view = await mount("list");
  try {
    let resolve;
    view.api.getMenuDetails = () =>
      new Promise((done) => {
        resolve = done;
      });
    await click(button("Edit"));
    await click(button("Add Product"));
    await input(document.querySelector("#catalog-nameEn"), "New item");
    await click(button("Use product settings"));
    await flush(() => resolve(shoe));
    assert.equal(document.querySelector("#catalog-nameEn").value, "New item");
    assert.equal(document.querySelector('[role="switch"]').getAttribute("aria-checked"), "true");
    assert.equal(code("SKU").value, "");
    assert.equal(code("Send to kitchen").checked, false);
  } finally {
    await view.close();
  }
});

test("starting from a reclassified item refuses a stale group and leaves the source intact", async () => {
  const view = await mount("grid");
  try {
    view.api.getMenuDetails = async () => ({ ...shoe, productCode: "MOVED" });
    await click(button("+ Add variant"));
    assert.match(view.errors.at(-1), /product changed/);
    assert.equal(document.querySelector("#catalog-nameEn"), null);
    assert.equal(view.writes.length, 0);
  } finally {
    await view.close();
  }
});

for (const mode of ["grid", "list"]) {
  test(
    mode + " keeps bulk tools hidden until selection and clears selection when searching",
    async () => {
      const view = await mount(mode);
      try {
        assert.equal(button("Bulk actions"), undefined);
        const box = document.querySelector('input[aria-label^="Select Cove"]');
        await click(box);
        assert.ok(button("Bulk actions"));
        assert.ok(button("Print labels"));
        const search = document.querySelector('input[placeholder="Name, SKU or barcode"]');
        await input(search, "not available");
        assert.equal(button("Bulk actions"), undefined);
        await input(search, "");
        assert.equal(document.querySelector('input[aria-label^="Select Cove"]').checked, false);
      } finally {
        await view.close();
      }
    },
  );
}

for (const role of ["WAITER", "ADMIN"]) {
  test(
    role + " can inspect categories, assignments and table QR tools with role-appropriate actions",
    async () => {
      const admin = role === "ADMIN";
      let resolvePreview;
      const deleted = [];
      const modules = {
        fetch: async (url) => {
          const id = deleted.length ? "t2" : "t1";
          assert.equal(
            url,
            "https://api.example.test/api/v1/qr/table/" +
              id +
              "?baseUrl=https%3A%2F%2Fdemo.example.test",
          );
          if (id === "t2")
            await new Promise((done) => {
              resolvePreview = done;
            });
          return { ok: true, blob: async () => new Blob([id]) };
        },
        authStore: { useAuthStore: (select) => select({ user: { role } }) },
        "react-hot-toast": { __esModule: true, default: { success() {}, error: assert.fail } },
        ConfirmDialog: {
          ConfirmDialog: ({ open, onConfirm }) =>
            open && React.createElement("button", { onClick: onConfirm }, "Confirm delete"),
        },
        EmptyState: { EmptyState: empty },
        Skeleton: { Skeleton: empty },
        errors: { getErrorMessage: String },
        format: { formatCurrency: String },
        LanguageContext: { useLanguage: () => ({ language: "EN" }) },
        categoryApi: { listCategories: async () => [{ id: "one", nameEn: "Accessories" }] },
        menuApi: admin ? { listMenuAdmin: async () => [shoe] } : { listMenu: async () => [shoe] },
        addonApi: {
          listAddOns: async () => [{ id: "a", nameEn: "Gift wrap", price: 20 }],
          getMenuItemAddOns: async () => [{ addOnId: "a" }],
        },
        modifierApi: {
          listModifierGroups: async () => [
            { id: "g", nameEn: "Box", options: [{ id: "o", nameEn: "Blue" }] },
          ],
          getMenuItemModifiers: async () => [],
        },
        tableApi: {
          listTables: async () => [
            { id: "t1", name: "Garden", isActive: true },
            { id: "t2", name: "Patio", isActive: true },
          ],
          deleteTable: async (id) => deleted.push(id),
        },
        settingsApi: { getShopSettings: async () => ({}) },
        useOrderHistory: { useTableOrders: () => ({ orders: [] }) },
        orderDisplaySummary: { getOrderDisplaySummary: () => ({ due: { total: 0 } }) },
        orderSessions: { nonTableLinks: () => [] },
        deliveryTable: { isDeliveryTable: () => false },
        client: { API_BASE_URL: "https://api.example.test" },
        runtime: { deployment: { publicUrl: "https://demo.example.test" } },
        "react-router-dom": { useNavigate: () => empty },
        nativeDocumentPrinter: {},
        fileDownload: {},
        shopProfile: {},
      };
      const root = createRoot(document.querySelector("main"));
      const render = (name) => {
        const Page = load("pages/" + name + ".tsx", modules)[name];
        return flush(() => root.render(React.createElement(Page)));
      };
      const adminActions = (...labels) => {
        for (const label of labels) assert.equal(Boolean(button(label)), admin, label);
      };
      try {
        await render("CategoriesPage");
        assert.match(document.body.textContent, /Accessories/);
        adminActions("Add Category", "Edit", "Archive");
        await render("CustomizationsPage");
        assert.match(document.body.textContent, /Gift wrap/);
        adminActions("Add Add-on");
        await click(button("Modifiers"));
        assert.match(document.body.textContent, /Blue/);
        adminActions("Add Group");
        assert.equal(Boolean(document.querySelector("[draggable=true]")), admin);
        await click(button("Menu Assignment"));
        assert.equal(document.querySelector("fieldset").disabled, !admin);
        assert.equal(document.querySelector('input[type="checkbox"]').checked, true);
        adminActions("Save Assignments");
        await render("TablesPage");
        assert.match(document.body.textContent, /Garden/);
        assert.ok(button("Copy") && button("Download"));
        assert.ok(document.querySelector("img[src^='blob:']"));
        adminActions("Add Table", "Edit", "Delete", "Close manually");
        if (admin) {
          await click(button("Delete"));
          await click(button("Confirm delete"));
          assert.deepEqual(deleted, ["t1"]);
          assert.doesNotMatch(document.body.textContent, /Garden/);
          assert.equal(typeof resolvePreview, "function");
          assert.ok(!document.querySelector("img"), "no stale QR during table change");
          await flush(() => resolvePreview());
          assert.equal(document.querySelector("img[src^='blob:']").alt, "Patio QR code");
        }
      } finally {
        await flush(() => root.unmount());
      }
    },
  );
}

test("a live return changes the refund quote and clears the previous confirmation", async () => {
  const form = await mountReturn();
  try {
    assert.match(document.body.textContent, /Refund 9\.67/);
    await click(form.confirm());
    assert.equal(button("Record refund").disabled, false);
    await form.render([{ id: "r1", quantity: 1, refund: 9.67, restocked: false }]);
    assert.match(document.body.textContent, /Refund 9\.66/);
    assert.equal(form.confirm().checked, false);
    assert.equal(button("Record refund").disabled, true);
    await click(form.confirm());
    await click(button("Record refund"));
    assert.equal(form.requests.length, 1);
    assert.equal(form.requests[0].expectedReturned, 1);
    assert.equal(form.refreshCount(), 1);
  } finally {
    await form.close();
  }
});

test("a lost retail return response refreshes the sale without repeating the write", async () => {
  const form = await mountReturn(new Error("timeout"));
  try {
    await click(form.confirm());
    await click(button("Record refund"));
    assert.equal(form.refreshCount(), 1);
    assert.equal(form.requests.length, 1);
    assert.match(form.errors.join(" "), /check the sale/i);
    assert.equal(form.confirm().checked, false);
    assert.equal(button("Record refund").disabled, true);
  } finally {
    await form.close();
  }
});

test("a conflicting return reloads the sale while a validation failure keeps the form", async () => {
  for (const status of [409, 400]) {
    const form = await mountReturn({ response: { status, data: { message: "Review quantity" } } });
    try {
      await click(form.confirm());
      await click(button("Record refund"));
      assert.equal(form.requests.length, 1);
      assert.equal(form.refreshCount(), status === 409 ? 1 : 0);
      assert.deepEqual(form.errors, ["Review quantity"]);
      assert.equal(form.confirm().checked, false);
    } finally {
      await form.close();
    }
  }
});

async function mountReturn(failure) {
  const axios = { isAxiosError: (error) => !!error.response };
  const requests = [];
  const errors = [];
  let refreshes = 0;
  const { RetailReturnForm } = load("components/RetailReturnForm.tsx", {
    axios,
    authStore: { useAuthStore: (select) => select({ user: { role: "ADMIN" } }) },
    client: {
      api: {
        post: async (url, body) => {
          assert.equal(url, "/api/v1/orders/sale/returns");
          requests.push(body);
          if (failure) throw failure;
        },
      },
    },
    format: { formatCurrency: String },
    errors: load("../../utils/errors.ts", { axios }),
    "react-hot-toast": {
      __esModule: true,
      default: { success() {}, error: (message) => errors.push(message) },
    },
  });
  const root = createRoot(document.querySelector("main"));
  const render = (returns) =>
    flush(() =>
      root.render(
        React.createElement(RetailReturnForm, {
          orderId: "sale",
          item: { id: "line", soldSku: shoe.sku, quantity: 3, lineTotal: "29.00", returns },
          onSaved: async () => {
            refreshes++;
          },
        }),
      ),
    );
  await render([]);
  return {
    requests,
    errors,
    refreshCount: () => refreshes,
    render,
    confirm: () => document.querySelectorAll('input[type="checkbox"]')[1],
    close: () => flush(() => root.unmount()),
  };
}
