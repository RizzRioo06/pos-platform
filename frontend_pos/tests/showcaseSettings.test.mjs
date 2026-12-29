import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<html><body></body></html>", { url: "https://admin.test/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
after(() => dom.window.close());
const flush = (action = () => {}) =>
  React.act(async () => {
    await action();
  });

async function mount(api, card = "ShowcaseSettingsCard", overrides = {}) {
  function load(file) {
    const exports = {};
    const code = ts.transpileModule(
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText;
    vm.runInNewContext(code, {
      exports,
      AbortController,
      require(name) {
        if (Object.hasOwn(overrides, name)) return overrides[name];
        if (name === "react") return React;
        if (name === "react-router-dom")
          return {
            Link: ({ to, children }) => React.createElement("a", { href: to }, children),
          };
        if (name.endsWith("/ui/StatusPill")) return load("shared/ui/StatusPill.tsx");
        if (name.endsWith("/workflowLabels")) return load("features/admin/lib/workflowLabels.ts");
        if (name.endsWith("/shopSetup")) return load("features/admin/lib/shopSetup.ts");
        if (name === "./orderSessions") return load("features/admin/lib/orderSessions.ts");
        if (name === "./paymentReceipt") return {};
        if (name === "react/jsx-runtime") return jsx;
        if (name === "lucide-react") return { Globe: () => null, Clock: () => null };
        if (name === "react-hot-toast")
          return { __esModule: true, default: { success() {}, error() {} } };
        if (name.endsWith("/utils/format")) return load("utils/format.ts");
        if (name.endsWith("/utils/errors")) return { getErrorMessage: (_, fallback) => fallback };
        if (name.endsWith("/settingsApi")) return load("api/settingsApi.ts");
        if (name.endsWith("/ui/Button")) return load("shared/ui/Button.tsx");
        if (name === "./utils") return { cn: () => "" };
        if (name === "./client") return { api };
        throw Error(`Unexpected dependency: ${name}`);
      },
    });
    return exports;
  }
  const folder = card === "SettingsPage" ? "pages" : "components";
  const Component = load("features/admin/" + folder + "/" + card + ".tsx")[card];
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await flush(() => root.render(React.createElement(Component)));
  return {
    element,
    close: async () => {
      await flush(() => root.unmount());
      element.remove();
    },
  };
}

test("admin price switch saves immediately and reloads the persisted preference", async () => {
  let persisted = true;
  const writes = [];
  const api = {
    async get(path) {
      assert.equal(path, "/api/v1/settings/showcase");
      return { data: { data: { showPublicPrices: persisted } } };
    },
    async patch(path, payload) {
      writes.push([path, payload.showPublicPrices]);
      persisted = payload.showPublicPrices;
      return { data: { data: { showPublicPrices: persisted } } };
    },
  };
  let view = await mount(api);
  try {
    let control = view.element.querySelector('[role="switch"]');
    assert.equal(control.getAttribute("aria-checked"), "true");
    await flush(() => control.click());
    assert.equal(control.getAttribute("aria-checked"), "false");
    assert.deepEqual(writes, [["/api/v1/settings/showcase", false]]);
    await view.close();
    view = await mount(api);
    control = view.element.querySelector('[role="switch"]');
    assert.equal(control.getAttribute("aria-checked"), "false");
    await flush(() => control.click());
    assert.equal(persisted, true);
    assert.equal(control.getAttribute("aria-checked"), "true");
  } finally {
    await view.close();
  }
});

test("failed admin saves preserve the confirmed value and prevent duplicate pending writes", async () => {
  let rejectSave;
  let writes = 0;
  const view = await mount({
    get: async () => ({ data: { data: { showPublicPrices: false } } }),
    patch: () => {
      writes++;
      return new Promise((_, reject) => {
        rejectSave = reject;
      });
    },
  });
  try {
    const control = view.element.querySelector('[role="switch"]');
    await flush(() => control.click());
    assert.equal(control.disabled, true);
    await flush(() => control.click());
    assert.equal(writes, 1);
    await flush(() => rejectSave(Error("offline")));
    assert.equal(control.disabled, false);
    assert.equal(control.getAttribute("aria-checked"), "false");
  } finally {
    await view.close();
  }
});

test("a failed initial settings load disables the switch until retry succeeds", async () => {
  let reads = 0;
  const view = await mount({
    get: async () => {
      if (++reads === 1) throw Error("offline");
      return { data: { data: { showPublicPrices: true } } };
    },
    patch: () => assert.fail("An unknown value must never be saved"),
  });
  try {
    const control = view.element.querySelector('[role="switch"]');
    assert.equal(control.disabled, true);
    assert.ok(view.element.querySelector('[role="alert"]'));
    await flush(() => view.element.querySelector('[role="alert"] button').click());
    assert.equal(control.disabled, false);
    assert.equal(control.getAttribute("aria-checked"), "true");
    assert.equal(view.element.querySelector('[role="alert"]'), null);
  } finally {
    await view.close();
  }
});

test("ordering presets are editable drafts until saved and a stale revision can be reloaded", async () => {
  const tableService = {
    tableOrdering: true,
    automaticKitchen: true,
    printReceiptByDefault: true,
    acceptCash: true,
    acceptPromptPay: true,
    defaultOrderType: "DINE_IN",
    defaultDeliveryFee: 8,
    defaultBoxFee: 4,
    opensAt: "09:30",
    closesAt: "19:00",
  };
  const counterService = {
    ...tableService,
    tableOrdering: false,
    automaticKitchen: false,
    printReceiptByDefault: false,
    defaultOrderType: "TAKEAWAY",
    defaultDeliveryFee: 0,
    defaultBoxFee: 0,
  };
  let settings = { ...tableService, version: 4 };
  const writes = [];
  const view = await mount(
    {
      get: async (path) => {
        assert.equal(path, "/api/v1/settings/ordering");
        return {
          data: {
            data: { settings, presets: { tableService, counterService }, timeZone: "Asia/Bangkok" },
          },
        };
      },
      patch: async (path, payload) => {
        assert.equal(path, "/api/v1/settings/ordering");
        writes.push(payload);
        if (payload.version !== settings.version) throw Error("Stale revision");
        settings = { ...payload, version: settings.version + 1 };
        return { data: { data: settings } };
      },
    },
    "OrderingDefaultsCard",
  );
  const click = (label) =>
    flush(() =>
      Array.from(view.element.querySelectorAll("button"))
        .find((el) => el.textContent === label)
        .click(),
    );
  const mode = () => view.element.querySelector("select").value;
  try {
    assert.equal(mode(), "DINE_IN");
    await click("Counter service");
    assert.equal(mode(), "TAKEAWAY");
    await click("Discard");
    assert.equal(mode(), "DINE_IN");
    assert.equal(writes.length, 0);
    await click("Counter service");
    const check = (label) =>
      Array.from(view.element.querySelectorAll("label"))
        .find((node) => node.textContent.includes(label))
        .querySelector("input");
    assert.equal(check("Table orders").checked, false);
    assert.equal(check("Automatic kitchen").checked, false);
    assert.equal(check("Select receipt").checked, false);
    await flush(() => check("Cash").click());
    await flush(() => check("PromptPay").click());
    assert.ok(view.element.querySelector("[role=alert]"));
    await click("Save defaults");
    assert.equal(writes.length, 0);
    await flush(() => check("Cash").click());
    await flush(() => check("PromptPay").click());
    await flush(() => check("Open all day").click());
    await click("Save defaults");
    assert.deepEqual(
      { ...writes[0] },
      { ...counterService, version: 4, opensAt: "00:00", closesAt: "00:00" },
    );
    settings = { ...settings, version: 6, defaultOrderType: "DELIVERY" };
    await click("Table service");
    await click("Save defaults");
    assert.ok(view.element.querySelector("[role=alert]"));
    await click("Reload saved values");
    assert.equal(mode(), "DELIVERY");
  } finally {
    await view.close();
  }
});

test("workflow previews keep unsaved policy edits and restore a previous revision only on save", async () => {
  const restaurant = {
    tableOrdering: true,
    automaticKitchen: true,
    stockedProductDefault: false,
    defaultOrderType: "DINE_IN",
  };
  const retail = {
    tableOrdering: false,
    automaticKitchen: false,
    stockedProductDefault: true,
    defaultOrderType: "TAKEAWAY",
  };
  const starting = {
    ...restaurant,
    version: 7,
    defaultBoxFee: 4.25,
    defaultDeliveryFee: 11.75,
    opensAt: "20:00",
    closesAt: "02:00",
    acceptCash: true,
    acceptPromptPay: false,
    printReceiptByDefault: false,
  };
  const config = {
    settings: starting,
    previousSettings: null,
    timeZone: "Asia/Bangkok",
    presets: { tableService: starting, counterService: { ...starting, ...retail } },
    suggestions: {
      restaurant,
      retail,
      cafe: { ...retail, stockedProductDefault: false, automaticKitchen: true },
      mixed: { ...restaurant, defaultOrderType: "TAKEAWAY" },
    },
  };
  const writes = [];
  const api = {
    get: async () => ({ data: { data: { ...config } } }),
    patch: async (path, body) => {
      assert.equal(path, "/api/v1/settings/ordering");
      assert.equal(body.version, config.settings.version);
      writes.push({ ...body });
      config.previousSettings = config.settings;
      config.settings = { ...body, version: body.version + 1 };
      return { data: { data: config.settings } };
    },
  };
  let view = await mount(api, "OrderingDefaultsCard");
  const click = (name) =>
    flush(() =>
      [...view.element.querySelectorAll("button")].find((b) => b.textContent === name).click(),
    );
  const preview = () => [...view.element.querySelectorAll("dt")].map((node) => node.textContent);
  try {
    const receipt = [...view.element.querySelectorAll("label")]
      .find((el) => el.textContent.includes("Select receipt"))
      .querySelector("input");
    await flush(() => receipt.click());
    await click("Counter café");
    await click("Mixed café and retail");
    await click("Retail");
    assert.match(view.element.textContent, /unpaid table orders/i);
    assert.match(view.element.textContent, /pending kitchen/i);
    assert.deepEqual(preview(), [
      "New staff order",
      "Table orders",
      "Automatic kitchen tickets",
      "New catalog items",
      "Receipt printing",
    ]);
    await click("Return to custom choices");
    assert.doesNotMatch(view.element.textContent, /pending kitchen/i);
    assert.deepEqual(preview(), ["Receipt printing"]);
    await click("Discard");
    assert.deepEqual(preview(), []);
    await click("Retail");
    assert.equal(writes.length, 0);
    await click("Save defaults");
    assert.deepEqual(writes[0], { ...starting, ...retail });
    await view.close();
    view = await mount(api, "OrderingDefaultsCard");
    await click("Preview previous settings");
    assert.equal(writes.length, 1);
    assert.equal(view.element.querySelector("select").value, "DINE_IN");
    await click("Discard");
    assert.equal(view.element.querySelector("select").value, "TAKEAWAY");
    await click("Preview previous settings");
    await click("Save defaults");
    assert.deepEqual(writes[1], { ...starting, version: 8 });
  } finally {
    await view.close();
  }
});

function setupSnapshot() {
  return {
    checkedAt: "2026-12-28T17:01:00Z",
    timeZone: "Asia/Bangkok",
    name: "Fictional store",
    usesDefaultName: false,
    workflow: "retail",
    validOrdering: true,
    ordering: {
      defaultOrderType: "TAKEAWAY",
      stockedProductDefault: true,
      tableOrdering: false,
      automaticKitchen: false,
      acceptCash: true,
      acceptPromptPay: false,
      printReceiptByDefault: false,
      opensAt: "09:00",
      closesAt: "18:00",
      defaultDeliveryFee: 0,
      defaultBoxFee: 0,
    },
    tables: null,
    kitchen: null,
    catalog: {
      categories: 1,
      active: 4,
      available: 4,
      hidden: 0,
      soldOut: 0,
      paused: 0,
      missingPrice: 0,
      blockedChoices: 0,
      choiceExamples: [],
      limitedReturns: 0,
      offSchedule: 0,
      prepared: 0,
    },
  };
}

async function setupView(getSnapshot) {
  return mount(
    {
      async get(path, config) {
        assert.equal(path, "/api/v1/settings/setup");
        assert.ok(config.signal && config.timeout > 0);
        const value = await getSnapshot(config.signal);
        return { data: { data: value } };
      },
    },
    "ShopSetupCard",
  );
}

const follow = (element, label) =>
  [...element.querySelectorAll("a")].find((a) => a.textContent === label)?.getAttribute("href");
const refreshCheck = (element) => flush(() => element.querySelector("button").click());

async function mountSettingsPage(device, initialQuery = "section=setup", createWaiter) {
  const printer = { connectionMode: "browser", printerName: "", autoPrint: false };
  const blank = () => null;
  return mount({}, "SettingsPage", {
    "react-router-dom": {
      useSearchParams() {
        const [params, select] = React.useState(initialQuery);
        return [new URLSearchParams(params), select];
      },
    },
    "lucide-react": new Proxy({}, { get: () => blank }),
    "../../../config/runtime": { deployment: { demoMode: false } },
    "../../../stores/authStore": { useAuthStore: () => ({ user: { role: "ADMIN" } }) },
    "../../../contexts/LanguageContext": { useLanguage: () => ({ language: "EN" }) },
    "../../../api/authApi": { createWaiter },
    "../../../utils/printOrder": {},
    "../../../utils/usbPrinter": { getWebUsbSupportStatus: () => ({}) },
    "../../../utils/nativeBluetoothPrinter": { isNativeBluetoothPrinterAvailable: () => false },
    "../../../utils/nativeUsbPrinter": { isNativeUsbPrinterAvailable: () => false },
    "../../../utils/nativeKitchenPrintService": {
      isNativeKitchenPrintServiceAvailable: () => true,
      getNativeKitchenPrintServiceStatus: () => device,
    },
    "../../../utils/printerSettings": {
      DEFAULT_PRINTER_SETTINGS: printer,
      getPrinterSettings: () => printer,
      getPrinterConnectionLabel: (value) => value,
    },
    "../layout/shopBrand": { useShopBrand: () => ({}) },
    "../layout/staffWorkflow": {
      useStaffWorkflow: () => ({ settings: { automaticKitchen: false } }),
    },
    "../components/ShopSetupCard": { ShopSetupCard: () => "Setup loaded" },
    "../../kitchen/KitchenModeCard": {
      KitchenModeCard: () => React.createElement("h3", null, "Queue"),
    },
    "../components/OrderingDefaultsCard": {
      OrderingDefaultsCard: () => React.createElement("h3", null, "Defaults"),
    },
    ...Object.fromEntries(
      [
        "DemoCatalogCard",
        "BrandingCard",
        "KitchenPrintLanguageStatus",
        "ShopProfileCard",
        "ShowcaseSettingsCard",
      ].map((name) => ["../components/" + name, { [name]: blank }]),
    ),
  });
}

test("a pending Android printer lookup does not block onboarding or reset unsaved account edits", async () => {
  let finish;
  const device = new Promise((resolve) => {
    finish = resolve;
  });
  const view = await mountSettingsPage(device);
  const { element } = view;
  const select = (section) =>
    flush(() =>
      [...element.querySelectorAll("nav button")].find((b) => b.textContent === section).click(),
    );
  try {
    assert.match(element.textContent, /Setup loaded/);
    await select("Accounts");
    const name = element.querySelector("#staff-name");
    await flush(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
        name,
        "Sam",
      );
      name.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    await select("Devices & language");
    assert.match(element.querySelector('[role="status"]').textContent, /Loading device/);
    await select("Accounts");
    await flush(() => finish({ enabled: true, running: true }));
    assert.equal(element.querySelector("#staff-name").value, "Sam");
    await select("Devices & language");
    assert.match(element.textContent, /Status: Running/);
  } finally {
    await view.close();
  }
});

test("register onboarding validates the staff name and uses the existing waiter endpoint without granting a role", async () => {
  const writes = [];
  const { element, close } = await mountSettingsPage(
    Promise.resolve(null),
    "section=accounts",
    async (body) => {
      writes.push({ ...body });
      return body;
    },
  );
  const fill = (id, value) =>
    flush(() => {
      const input = element.querySelector("#staff-" + id);
      assert.ok(input.labels.length);
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
        input,
        value,
      );
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
  const create = () =>
    flush(() =>
      [...element.querySelectorAll("button")]
        .find((b) => b.textContent === "Create staff account")
        .click(),
    );
  try {
    assert.match(element.textContent, /Waiter role/);
    await fill("name", " A ");
    await fill("email", "staff@example.invalid");
    await fill("password", "fictional");
    await fill("password-confirm", "fictional");
    await create();
    assert.equal(writes.length, 0);
    await fill("name", " Sam ");
    await create();
    assert.deepEqual(writes, [
      { name: "Sam", email: "staff@example.invalid", password: "fictional" },
    ]);
    assert.equal(element.querySelector("#staff-password").value, "");
  } finally {
    await close();
  }
});

test("the queue review shortcut opens one visible kitchen panel and failed device reads stay unknown", async () => {
  const { element, close } = await mountSettingsPage(
    Promise.resolve(null),
    "section=ordering&review=kitchen",
  );
  try {
    assert.deepEqual(
      [...element.querySelectorAll("h3")].map((h) => h.textContent),
      ["Queue", "Defaults"],
    );
    assert.equal(element.querySelector("h3").closest("details"), null);
    await flush(() =>
      [...element.querySelectorAll("nav button")]
        .find((b) => b.textContent === "Devices & language")
        .click(),
    );
    assert.match(element.textContent, /Status: Unknown/);
    assert.doesNotMatch(element.textContent, /Status: Stopped/);
  } finally {
    await close();
  }
});

test("setup guides a new shop through saved identity, category and catalog without imposing restaurant tools on retail", async () => {
  const data = setupSnapshot();
  data.usesDefaultName = true;
  Object.assign(data.catalog, { categories: 0, active: 0, available: 0 });
  const view = await setupView(() => structuredClone(data));
  const { element } = view;
  const next = () => element.querySelector("a").getAttribute("href");
  try {
    assert.equal(next(), "/admin/settings?section=profile");
    assert.match(element.textContent, /2 of 4 setup checks passed/);
    data.usesDefaultName = false;
    await refreshCheck(element);
    assert.equal(next(), "/admin/categories");
    data.catalog.categories = 1;
    await refreshCheck(element);
    assert.equal(next(), "/admin/menu");
    assert.match(element.textContent, /catalog CSV/);
    data.catalog.active = data.catalog.available = 2;
    await refreshCheck(element);
    assert.match(element.textContent, /4 of 4 setup checks passed/);
    assert.match(element.textContent, /Retail/);
    assert.match(element.textContent, /29 Dec 2026/);
    assert.doesNotMatch(element.textContent, /table ordering|QR codes|kitchen|PromptPay/i);
    assert.equal(follow(element, "Open accounts"), "/admin/settings?section=accounts");
    assert.equal(follow(element, "Check devices"), "/admin/settings?section=devices");
  } finally {
    await view.close();
  }
});

test("mixed and café checks distinguish automatic closing, disabled tables and printer or screen routing", async () => {
  const data = setupSnapshot();
  Object.assign(data, {
    workflow: "mixed",
    kitchen: "SCREEN",
    tables: { total: 2, openNow: 0, manualClosed: 0 },
  });
  Object.assign(data.ordering, {
    tableOrdering: true,
    automaticKitchen: true,
    stockedProductDefault: false,
    opensAt: "21:00",
    closesAt: "03:00",
  });
  data.catalog.prepared = 2;
  const view = await setupView(() => structuredClone(data));
  const { element } = view;
  try {
    assert.match(element.textContent, /5 of 5 setup checks passed/);
    assert.match(element.textContent, /overnight/);
    assert.match(element.textContent, /Automatic tables open during shop hours/);
    assert.equal(follow(element, "Kitchen screen"), "/admin/kitchen");
    data.tables.manualClosed = 2;
    await refreshCheck(element);
    assert.match(element.textContent, /4 of 5 setup checks passed/);
    assert.match(element.textContent, /closed manually/);
    data.tables.total = data.tables.manualClosed = 0;
    await refreshCheck(element);
    assert.match(element.textContent, /Delivery links are separate/);
    assert.equal(follow(element, "Manage tables"), "/admin/tables");
    Object.assign(data, { workflow: "cafe", kitchen: "PRINT", tables: null });
    data.ordering.tableOrdering = false;
    await refreshCheck(element);
    assert.match(element.textContent, /Counter café/);
    assert.equal(follow(element, "Check printer"), "/admin/settings?section=devices");
    assert.doesNotMatch(element.textContent, /Table ordering|QR codes/);
  } finally {
    await view.close();
  }
});

test("a new installation explains table defaults before the first catalog entry", async () => {
  const data = setupSnapshot();
  data.workflow = "restaurant";
  Object.assign(data.ordering, {
    version: 0,
    defaultOrderType: "DINE_IN",
    tableOrdering: true,
    automaticKitchen: true,
    stockedProductDefault: false,
  });
  data.tables = { total: 0, openNow: 0, manualClosed: 0 };
  data.kitchen = "PRINT";
  Object.assign(data.catalog, { active: 0, available: 0 });
  const view = await setupView(() => structuredClone(data));
  try {
    assert.equal(follow(view.element, "Choose workflow"), "/admin/settings?section=ordering");
    assert.equal(follow(view.element, "Add items"), "/admin/menu");
    data.ordering.version++;
    await refreshCheck(view.element);
    assert.equal(follow(view.element, "Choose workflow"), undefined);
  } finally {
    await view.close();
  }
});

test("retail setup flags prepared items and work left behind by disabled shortcuts", async () => {
  const data = setupSnapshot();
  data.catalog.prepared = 2;
  data.handoff = { unpaidDineIn: 3, kitchenTickets: 1, kitchenPrints: 2 };
  const view = await setupView(() => structuredClone(data));
  const { element } = view;
  try {
    assert.match(element.textContent, /Prepared items · 2/);
    assert.match(element.textContent, /merchandise returns/i);
    assert.equal(follow(element, "Review item types"), "/admin/menu");
    assert.equal(follow(element, "Review table orders"), "/admin/orders?section=table&scope=open");
    assert.equal(follow(element, "Review tickets"), "/admin/kitchen");
    assert.equal(
      follow(element, "Review print queue"),
      "/admin/settings?section=ordering&review=kitchen",
    );
    assert.match(element.textContent, /4 of 4 setup checks passed/);
    assert.doesNotMatch(element.textContent, /Table QR codes|Kitchen handoff/);
    data.handoff = { unpaidDineIn: 0, kitchenTickets: 0, kitchenPrints: 0 };
    data.catalog.prepared = 0;
    await refreshCheck(element);
    assert.doesNotMatch(
      element.textContent,
      /Review existing work|Prepared items|kitchen|table orders/i,
    );
  } finally {
    await view.close();
  }
});

test("custom setup reports missing tender and unusable choices with direct repair links", async () => {
  const data = setupSnapshot();
  data.workflow = null;
  data.ordering.acceptCash = false;
  Object.assign(data.catalog, {
    active: 5,
    available: 0,
    soldOut: 1,
    hidden: 2,
    offSchedule: 2,
    blockedChoices: 2,
    choiceExamples: ["Blue cup"],
  });
  const view = await setupView(() => data);
  const { element } = view;
  try {
    assert.match(element.textContent, /Custom/);
    assert.match(element.textContent, /Enable at least one payment/);
    assert.match(element.textContent, /Blue cup/);
    assert.equal(follow(element, "Review payments"), "/admin/settings?section=ordering");
    assert.equal(follow(element, "Review choices"), "/admin/customizations");
    assert.equal(follow(element, "Review stock"), "/admin/product-stock");
    assert.equal(follow(element, "Review schedule"), "/admin/daily-specials");
    assert.match(element.textContent, /2 of 4 setup checks passed/);
  } finally {
    await view.close();
  }
});

test("failed setup refresh drops stale success, retries, and cancels pending requests on exit", async () => {
  let calls = 0,
    signal;
  const view = await setupView((current) => {
    signal = current;
    calls++;
    if (calls === 2) throw Error("offline");
    if (calls === 4) return new Promise(() => {});
    return setupSnapshot();
  });
  const { element } = view;
  try {
    assert.ok(element.querySelector("progress"));
    await refreshCheck(element);
    assert.ok(element.querySelector('[role="alert"]'));
    assert.equal(element.querySelector("progress"), null);
    await refreshCheck(element);
    assert.equal(element.querySelector("progress").value, 4);
    await refreshCheck(element);
    assert.match(element.textContent, /Checking saved settings/);
  } finally {
    await view.close();
  }
  assert.equal(signal.aborted, true);
});
