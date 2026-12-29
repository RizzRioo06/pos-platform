import assert from "node:assert/strict";
import test, { after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://cashier.example.test" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
beforeEach(() => {
  window.sessionStorage.clear();
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
});
after(async () => {
  // The dialog restores focus on the next task. Keep the DOM installed until then.
  await new Promise((resolve) => setTimeout(resolve, 0));
  restore();
  dom.window.close();
});

const shoe = {
  id: "shoe",
  nameEn: "Runner",
  price: 25.5,
  sku: "RUN-1",
  barcode: "000019",
  hasStockTracking: true,
  stock: 3,
  sendToKitchen: false,
  categoryId: "goods",
  isAvailable: true,
};
const tea = {
  id: "tea",
  nameEn: "Jasmine",
  price: 10,
  sku: "TEA",
  sendToKitchen: true,
  hasActiveModifiers: true,
  isAvailable: true,
};
const modifier = {
  modifierGroup: { nameEn: "Size", options: [{ id: "large", nameEn: "Large", extraPrice: 2 }] },
  modifierGroupId: "sizes",
  minSelection: 1,
  maxSelection: 1,
};
const act = (fn) =>
  React.act(async () => {
    await fn();
  });
const label = (name) => document.querySelector('[aria-label="' + name + '"]');
const button = (text) =>
  [...document.querySelectorAll("button")].find((el) => el.textContent.trim().startsWith(text));
const click = (el) => act(() => el.click());
function fill(el, value) {
  return act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
async function scan(value, flags = {}) {
  const search = label("Search or scan items");
  search.focus();
  await fill(search, value);
  await act(() =>
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...flags })),
  );
}

async function waitUntil(predicate) {
  for (let i = 0; i < 100 && !predicate(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  assert.ok(predicate(), "UI did not settle");
}

async function mount(options = {}) {
  const token = options.token ?? "fictional-local-login";
  const writes = [],
    messages = [],
    routes = [];
  const modules = {
    react: React,
    runtime: {
      deployment: { id: options.deployment ?? "local", apiUrl: "https://api.example.test" },
    },
    context: { useDemoRuntime: () => ({ generation: options.generation ?? "first" }) },
    authStore: {
      useAuthStore: (select) =>
        select({ user: { id: options.staff ?? "staff", role: options.role ?? "WAITER" }, token }),
    },
    "jsx-runtime": jsx,
    "react-router-dom": { useNavigate: () => (url) => routes.push(url) },
    "react-hot-toast": {
      __esModule: true,
      default: { success() {}, error: (message) => messages.push(message) },
    },
    "lucide-react": new Proxy({}, { get: () => () => null }),
    BrandImage: { BrandImage: () => null },
    LanguageContext: { useLanguage: () => ({ language: "EN" }) },
    shopBrand: { useCatalogTerms: () => ({ catalog: "Products", item: "Product" }) },
    settingsApi: {
      getOrderingSettings: async () => ({
        settings: {
          defaultOrderType: "TAKEAWAY",
          defaultDeliveryFee: 0,
          tableOrdering: options.tableOrdering ?? true,
          automaticKitchen: options.automaticKitchen ?? true,
        },
      }),
    },
    tableApi: { listTables: options.listTables ?? (async () => []) },
    customerMenuApi: {
      getCustomerMenu: async () => ({ items: [shoe, tea], categories: [], dailySpecialIds: [] }),
    },
    customerI18n: { getCustomerText: () => "Specials" },
    errors: { getErrorMessage: (error) => error.message },
    orderApi: {
      createManualOrder: async (payload, key) => {
        writes.push({ payload, key });
        if (options.submit) return options.submit();
        return { id: "confirmation" };
      },
    },
    addonApi: { getMenuItemAddOns: async () => [] },
    modifierApi: { getMenuItemModifiers: options.modifiers ?? (async () => [modifier]) },
    client: {
      api: options.api,
      authStorage: { getToken: () => options.login?.() ?? token },
      API_BASE_URL: "https://api.example.test",
    },
  };
  function load(file) {
    const exports = {};
    const code = ts.transpileModule(
      readFileSync(new URL("../src/" + file, import.meta.url), "utf8"),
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
      crypto: options.noCrypto ? {} : globalThis.crypto,
      TextEncoder,
      TextDecoder,
      URL,
      require(path) {
        const key = path.split("/").at(-1);
        if (["DialogFrame", "Button", "Fields"].includes(key)) return shared(key);
        if (Object.hasOwn(modules, key)) return modules[key];
        throw Error("Unexpected dependency " + path);
      },
    });
    return exports;
  }
  modules.staffWorkflow = load("features/admin/layout/staffWorkflow.ts");
  modules.customerProfileApi = load("api/customerProfileApi.ts");
  modules.CustomerDirectory = load("features/admin/components/CustomerDirectory.tsx");
  modules.useOnline = load("shared/useOnline.ts");
  modules.manualOrderRecovery = load("features/admin/manualOrderRecovery.ts");
  modules.amounts = load("shared/amounts.ts");
  modules.legacyBoxFee = load("shared/legacyBoxFee.ts");
  modules.format = load("utils/format.ts");
  modules.deliveryTable = load("features/admin/deliveryTable.ts");
  modules.catalog = load("features/admin/catalog.ts");
  modules.manualOrder = load("features/admin/manualOrder.ts");
  modules.customerTypes = load("features/customer/customerTypes.ts");
  modules.ManualItemDialog = load("features/admin/components/ManualItemDialog.tsx");
  modules.ManualOrderSession = load("features/admin/components/ManualOrderSession.tsx");
  let Page;
  if (options.detail) {
    modules["react-router-dom"].useSearchParams = () => [new URLSearchParams("orderId=anchor")];
    modules.settingsApi.getShopSettings = async () => ({ name: "Test" });
    modules.orderApi.listOrders = options.loadDetails ?? (async () => [options.detail]);
    modules.errors.isUncertainWrite = () => true;
    modules.orderApi.addOrderItem = async (id, payload) => {
      writes.push({ id, payload });
      if (options.addError) throw options.addError;
      return options.detail;
    };
    modules.socket = { createAppSocket: () => ({ on() {}, connect() {} }), destroyAppSocket() {} };
    modules.printJobApi = {};
    modules.printerSettings = {};
    for (const name of [
      "OrderCustomer",
      "ReceiptDialog",
      "StripeOrderPayment",
      "RetailReturnForm",
      "EmptyState",
      "Skeleton",
      "OrderGroupPaymentDialog",
      "ConfirmDialog",
      "StatusPill",
    ]) {
      modules[name] = { [name]: () => null };
    }
    modules.paymentSocket = load("lib/paymentSocket.ts");
    for (const lib of [
      "paymentReceipt",
      "shopDay",
      "orderSessions",
      "orderDisplaySummary",
      "useOrderHistory",
    ]) {
      modules[lib] = load("features/admin/lib/" + lib + ".ts");
    }
    Page = load("features/admin/pages/OrderDetailPage.tsx").OrderDetailPage;
  } else {
    Page = load("features/admin/pages/ManualOrderPage.tsx").ManualOrderPage;
  }
  const root = createRoot(document.querySelector("main"));
  await act(() => root.render(React.createElement(Page)));
  await waitUntil(() => !document.body.textContent.includes("Checking previous order"));
  return { writes, messages, routes, close: () => act(() => root.unmount()) };
}

test("tap, scan and edit preserve separate notes and enforce combined variant stock", async () => {
  const view = await mount();
  try {
    await click(label("Add Runner · RUN-1"));
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await click(label("Edit Runner"));
    await fill(label("Item quantity"), "4");
    assert.ok(button("Save changes").disabled);
    await fill(label("Item quantity"), "2");
    await fill(document.querySelector('[role="dialog"] textarea'), "Gift wrap");
    await click(button("Save changes"));
    await scan("000019", { repeat: true });
    assert.equal(label("Search or scan items").value, "000019");
    await scan("000019");
    assert.equal(label("Search or scan items").value, "");
    assert.equal(document.querySelectorAll('[aria-label="Edit Runner"]').length, 2);
    await scan("run-1");
    assert.match(view.messages.at(-1), /All available/);
    await click(label("Edit Runner"));
    await fill(label("Item quantity"), "3");
    assert.ok(button("Save changes").disabled);
    await click(label("Close item options"));
    await click(button("Use walk-in customer"));
    await click(button("Create order"));
    await waitUntil(() => view.writes.length > 0);
    assert.deepEqual(
      Array.from(view.writes[0].payload.items, (item) => [item.quantity, item.customerNote]),
      [
        [2, "Gift wrap"],
        [1, undefined],
      ],
    );
    assert.equal(view.routes[0], "/admin/order-detail?orderId=confirmation");
  } finally {
    await view.close();
  }
});

test("scans retain leading zeroes, reject unknown codes and reuse only a plain line", async () => {
  const view = await mount();
  try {
    await scan("19");
    assert.match(view.messages.at(-1), /No available item/);
    await scan("000019");
    await scan("run-1");
    assert.equal(document.querySelectorAll('[aria-label="Edit Runner"]').length, 1);
    assert.match(document.querySelector("aside").textContent, /2 items/);
    assert.match(document.querySelector("aside").textContent, /฿51/);
  } finally {
    await view.close();
  }
});

test("required options survive edit, cancel and retry after a failed options request", async () => {
  let loads = 0;
  const view = await mount({
    modifiers: async () => {
      if (++loads === 1) throw new Error("Options offline");
      return [modifier];
    },
  });
  try {
    await scan("tea");
    assert.match(document.querySelector('[role="alert"]').textContent, /Options offline/);
    await click(button("Try again"));
    await click(button("Add to order"));
    assert.match(view.messages.at(-1), /Size/);
    await click(button("Large"));
    await click(button("Add to order"));
    await click(label("Edit Jasmine"));
    assert.equal(button("Large").getAttribute("aria-pressed"), "true");
    await fill(label("Item quantity"), "8");
    await click(label("Close item options"));
    await click(button("Use walk-in customer"));
    await click(button("Create order"));
    await waitUntil(() => view.writes.length > 0);
    const item = view.writes[0].payload.items[0];
    assert.equal(item.quantity, 1);
    assert.deepEqual([...item.modifierOptionIds], ["large"]);
  } finally {
    await view.close();
  }
});

test("a submitting cart is locked and retry sends the same key and payload", async () => {
  let reject;
  const view = await mount({
    submit: () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  });
  try {
    await scan("000019");
    await click(button("Use walk-in customer"));
    await click(button("Create order"));
    await waitUntil(() => view.writes.length > 0);
    assert.ok(label("Search or scan items").matches(":disabled"));
    await click(label("Increase quantity"));
    await act(() => reject(new Error("offline")));
    assert.equal(button("Create order"), undefined);
    await click(button("Retry same order"));
    assert.equal(view.writes.length, 2);
    assert.equal(view.writes[0].key, view.writes[1].key);
    assert.equal(view.writes[0].payload, view.writes[1].payload);
    await act(() => reject(new Error("offline")));
  } finally {
    await view.close();
  }
});

async function setOnline(value) {
  await act(() => {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value });
    window.dispatchEvent(new window.Event(value ? "online" : "offline"));
  });
}

async function interrupt(options = {}) {
  const view = await mount({
    submit: async () => {
      throw new Error("Response lost");
    },
    ...options,
  });
  try {
    await scan("000019");
    await fill(document.querySelector("#order-customer-name"), "Fictional Customer");
    await click(button("Create order"));
    await waitUntil(() => button("Retry same order"));
    assert.equal(view.writes.length, 1);
    return view.writes[0];
  } finally {
    await view.close();
  }
}

test("a lost response survives reload without plaintext, automatic replay or reliance on today's catalog", async () => {
  const first = await interrupt();
  const raw = window.sessionStorage.getItem(window.sessionStorage.key(0));
  assert.ok(raw);
  for (const fragment of ["Fictional Customer", first.key, "fictional-local-login"])
    assert.ok(!raw.includes(fragment));
  const view = await mount();
  try {
    assert.equal(view.writes.length, 0);
    assert.equal(label("Search or scan items"), null);
    assert.match(document.body.textContent, /Runner/);
    await setOnline(false);
    assert.ok(button("Reconnect to retry").disabled);
    await setOnline(true);
    assert.equal(view.writes.length, 0);
    await click(button("Retry same order"));
    assert.equal(view.writes[0].key, first.key);
    assert.equal(JSON.stringify(view.writes[0].payload), JSON.stringify(first.payload));
    assert.equal(window.sessionStorage.length, 0);
    assert.equal(view.routes.length, 1);
  } finally {
    await view.close();
  }
});

test("pending requests stay isolated by deployment, staff member, demo generation and login", async () => {
  await interrupt();
  for (const other of [{ deployment: "other" }, { generation: "second" }, { staff: "other" }]) {
    const view = await mount(other);
    try {
      assert.ok(label("Search or scan items"));
      assert.equal(button("Retry same order"), undefined);
    } finally {
      await view.close();
    }
  }
  const view = await mount({ token: "replacement-login" });
  try {
    assert.equal(button("Retry same order"), undefined);
    assert.ok(!document.body.textContent.includes("Runner"));
    assert.ok(button("Clear recovery").disabled);
    await click(document.querySelector("input[type=checkbox]"));
    await click(button("Clear recovery"));
    assert.equal(view.writes.length, 0);
    assert.equal(window.sessionStorage.length, 0);
    assert.ok(label("Search or scan items"));
  } finally {
    await view.close();
  }
});

test("LAN without Web Crypto keeps a warning, never a customer payload", async () => {
  await interrupt({ noCrypto: true });
  assert.equal(window.sessionStorage.getItem(window.sessionStorage.key(0)), "check-orders");
  const view = await mount({ noCrypto: true });
  try {
    assert.equal(button("Retry same order"), undefined);
    assert.ok(button("Clear recovery").disabled);
  } finally {
    await view.close();
  }
});

test("offline drafts are held, and an explicit API validation error permits correction", async () => {
  const view = await mount({
    submit: async () => {
      throw { response: { status: 400, data: { success: false } }, message: "Out of stock" };
    },
  });
  try {
    await scan("000019");
    await click(button("Use walk-in customer"));
    await setOnline(false);
    assert.ok(button("Reconnect to create order").disabled);
    await setOnline(true);
    assert.equal(view.writes.length, 0);
    await click(button("Create order"));
    await waitUntil(() => view.writes.length > 0);
    assert.equal(window.sessionStorage.length, 0);
    assert.ok(button("Create order"));
    assert.ok(label("Edit Runner"));
  } finally {
    await view.close();
  }
});

test("a changed login prevents sending a cart under a different staff member", async () => {
  let token = "fictional-local-login";
  const view = await mount({ login: () => token });
  try {
    await scan("000019");
    await click(button("Use walk-in customer"));
    token = "another-login";
    await click(button("Create order"));
    assert.equal(view.writes.length, 0);
    assert.match(view.messages.at(-1), /login changed/);
  } finally {
    await view.close();
  }
});

test("a server conflict or invalid response cannot silently unlock an ambiguous order", async () => {
  const conflict = {
    response: { status: 409, data: { success: false, code: "IDEMPOTENCY_IN_PROGRESS" } },
  };
  await interrupt({
    submit: async () => {
      throw conflict;
    },
  });
  const view = await mount({ submit: async () => ({}) });
  try {
    await click(button("Retry same order"));
    assert.equal(view.routes.length, 0);
    assert.equal(window.sessionStorage.length, 1);
    assert.ok(button("Clear recovery").disabled);
    assert.equal(button("Create order"), undefined);
  } finally {
    await view.close();
  }
});

test("corrupted recovery state requires manual review and is never replayed", async () => {
  await interrupt();
  window.sessionStorage.setItem(window.sessionStorage.key(0), "{damaged");
  const view = await mount();
  try {
    assert.equal(view.writes.length, 0);
    assert.equal(button("Retry same order"), undefined);
    assert.ok(button("Clear recovery").disabled);
  } finally {
    await view.close();
  }
});

test("recovering a delivery keeps its original session and exact address without displaying it", async () => {
  const view = await mount({
    submit: async () => {
      throw new Error("network interrupted");
    },
  });
  const address = "Fictional delivery destination";
  try {
    await scan("000019");
    await click(button("Delivery"));
    await fill(document.querySelector("#order-customer-name"), "Delivery customer");
    await fill(document.querySelector("aside textarea"), address);
    await click(button("Create order"));
    await waitUntil(() => button("Retry same order"));
    assert.ok(view.writes[0].payload.deliverySessionId);
    assert.ok(!window.sessionStorage.getItem(window.sessionStorage.key(0)).includes(address));
  } finally {
    await view.close();
  }
  const restored = await mount();
  try {
    assert.ok(!document.body.textContent.includes(address));
    await click(button("Retry same order"));
    assert.equal(JSON.stringify(restored.writes[0]), JSON.stringify(view.writes[0]));
  } finally {
    await restored.close();
  }
});

test("blocked storage still allows an explicit same-key retry on the open screen", async () => {
  const original = Object.getOwnPropertyDescriptor(window, "sessionStorage");
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    get() {
      throw new Error("Storage unavailable");
    },
  });
  let attempts = 0;
  try {
    const view = await mount({
      submit: async () => {
        if (++attempts === 1) throw new Error("Network error");
        return { id: "recovered" };
      },
    });
    try {
      await scan("000019");
      await click(button("Use walk-in customer"));
      await click(button("Create order"));
      await waitUntil(() => button("Retry same order"));
      assert.match(document.body.textContent, /only available on this open screen/);
      await click(button("Retry same order"));
      assert.equal(view.writes[0].key, view.writes[1].key);
      assert.equal(view.routes[0], "/admin/order-detail?orderId=recovered");
    } finally {
      await view.close();
    }
  } finally {
    Object.defineProperty(window, "sessionStorage", original);
  }
});

test("only an admin can pick a profile and manual submission sends just its reference", async () => {
  const waiter = await mount();
  try {
    assert.equal(button("Link customer"), undefined);
  } finally {
    await waiter.close();
  }
  const profile = {
    id: "profile-id",
    version: 3,
    isActive: true,
    name: "Example Guest",
    phone: "1234567",
    email: null,
  };
  const view = await mount({
    role: "ADMIN",
    api: {
      post: async (path, body) => {
        assert.equal(path, "/api/v1/customers/search");
        assert.equal(body.search, profile.phone);
        return { data: { data: { customers: [profile], nextCursor: null } } };
      },
    },
  });
  try {
    await scan("run-1");
    await click(button("Link customer"));
    await fill(label("Search customers"), profile.phone);
    await waitUntil(() => button(profile.name));
    await click(button(profile.name));
    assert.equal(document.querySelector("#order-customer-name").value, "");
    await click(button("Use walk-in customer"));
    await click(button("Create order"));
    await waitUntil(() => view.writes.length === 1);
    const payload = JSON.parse(JSON.stringify(view.writes[0].payload));
    assert.deepEqual(payload.customerProfile, { id: profile.id, version: 3 });
    assert(!JSON.stringify(payload).includes(profile.phone));
    assert(!JSON.stringify(payload).includes(profile.name));
  } finally {
    await view.close();
  }
});

test("counter mode skips table loading and dine-in fails independently", async () => {
  let calls = 0;
  const listTables = async () => {
    calls++;
    throw Error("tables unavailable");
  };
  for (const tableOrdering of [false, true]) {
    const view = await mount({ tableOrdering, listTables });
    try {
      assert.equal(calls, 0);
      assert.ok(label("Add Runner · RUN-1"));
      if (!tableOrdering) assert.equal(button("Dine in"), undefined);
      else {
        await click(button("Dine in"));
        assert.equal(calls, 1);
        assert.ok(button("Retry tables"));
        await click(button("Takeaway"));
        assert.ok(label("Add Runner · RUN-1"));
      }
    } finally {
      await view.close();
    }
  }
});

test("counter service keeps café pickup and retail sale language separate", async () => {
  for (const automaticKitchen of [true, false]) {
    const view = await mount({ tableOrdering: false, automaticKitchen });
    try {
      assert.equal(
        document.querySelector("h1").textContent,
        automaticKitchen ? "New order" : "New sale",
      );
      assert.ok(button(automaticKitchen ? "Takeaway" : "Counter sale"));
      assert.equal(button("Dine in"), undefined);
    } finally {
      await view.close();
    }
  }
});

test("a later addition to a table bill requires options and sends the chosen IDs, note and quantity", async () => {
  const view = await mount({
    detail: {
      id: "anchor",
      orderType: "DINE_IN",
      tableId: "table",
      status: "OPEN",
      paymentStatus: "UNPAID",
      orderNumber: "TEST",
      createdAt: "2026-01-01T00:00:00Z",
      grandTotal: 25.5,
      items: [
        {
          id: "l",
          menuItemId: "shoe",
          menuItem: shoe,
          quantity: 1,
          unitPrice: 25.5,
          lineTotal: 25.5,
          status: "ACTIVE",
        },
      ],
    },
  });
  try {
    assert.ok(button("Review full bill"));
    await click(button("Add Item"));
    await act(() => {
      const select = document.getElementById("add-catalog-item");
      select.value = "tea";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    await click(button("Choose options"));
    await click(button("Add to order"));
    assert.match(view.messages.at(-1), /Size/);
    assert.equal(view.writes.length, 0);
    await click(button("Large"));
    await fill(label("Item quantity"), "2");
    await fill(document.querySelector('[role="dialog"] textarea'), "No ice");
    await click(button("Add to order"));
    assert.deepEqual(JSON.parse(JSON.stringify(view.writes)), [
      {
        id: "anchor",
        payload: {
          type: "MENU_ITEM",
          menuItemId: "tea",
          quantity: 2,
          addOnIds: [],
          modifierOptionIds: ["large"],
          customerNote: "No ice",
        },
      },
    ]);
  } finally {
    await view.close();
  }
});

test("a lost addition response closes the submit form and reloads without replay", async () => {
  const detail = {
    id: "anchor",
    orderType: "TAKEAWAY",
    orderNumber: "TEST",
    status: "OPEN",
    paymentStatus: "UNPAID",
    createdAt: "2026-01-01T00:00:00Z",
    grandTotal: 10,
    items: [
      {
        id: "l",
        menuItem: tea,
        menuItemId: "tea",
        quantity: 1,
        unitPrice: 10,
        lineTotal: 10,
        status: "ACTIVE",
      },
    ],
  };
  let reads = 0;
  const view = await mount({
    detail,
    addError: Error("timeout"),
    loadDetails: async () => {
      reads++;
      return [detail];
    },
  });
  try {
    await click(button("Add Item"));
    await act(() => {
      const select = document.getElementById("add-catalog-item");
      select.value = "shoe";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    await click(button("Add to Order"));
    assert.equal(view.writes.length, 1);
    assert.equal(reads, 2);
    assert.match(view.messages.at(-1), /Check the refreshed bill/);
    assert.equal(document.getElementById("add-catalog-item"), null);
  } finally {
    await view.close();
  }
});
