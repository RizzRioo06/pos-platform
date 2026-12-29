import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

// Regression tests execute actual provider, route effects, checkout, and transfer
// review. Only HTTP/socket/visual boundaries are simulated; no real order prints.
const dom = new JSDOM("<html><body></body></html>", { url: "https://customer.test" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
const router = await import("react-router-dom");
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const table5 = { id: "00000000-0000-4000-8000-000000000005", name: "Table5", isActive: true };
const table6 = { ...table5, id: "00000000-0000-4000-8000-000000000006", name: "Table6" };
const menu = { categories: [], items: [], dailySpecialIds: [] };
const draft = (quantity = 1) => ({
  cartId: crypto.randomUUID(),
  menuItemId: "simulated-tea",
  name: "Tea",
  basePrice: 10,
  unitPrice: 10,
  quantity,
  addOnTotal: 0,
  modifierTotal: 0,
  addOns: [],
  modifierOptions: [],
  addOnIds: [],
  modifierOptionIds: [],
});
const pathFor = (table) => `/waiter/menu?tableId=${table.id}&orderMode=DINE_IN`;
const flush = (action = () => {}) =>
  React.act(async () => {
    await action();
  });
const wrapper = ({ children }) => React.createElement("div", null, children);
const noop = () => null;

function modules(api) {
  const cache = new Map();
  const load = (relative) => {
    const path = new URL(`../src/${relative}`, import.meta.url);
    if (cache.has(path.href)) return cache.get(path.href);
    const exports = {};
    cache.set(path.href, exports);
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      fileName: path.pathname,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    vm.runInNewContext(
      code,
      {
        exports,
        window,
        Event: window.Event,
        crypto: globalThis.crypto,
        console,
        require: (name) => {
          if (name.endsWith("/usePublicShop"))
            return { useOrderingShop: () => ({ name: "Fictional Tea", logoUrl: null }) };
          if (name.endsWith("/shared/BrandImage")) return load("shared/BrandImage.tsx");
          if (name.endsWith("/config/product")) return load("config/product.ts");
          if (name === "react") return React;
          if (name === "react/jsx-runtime") return jsx;
          if (name === "react-router-dom") return router;
          if (name === "lucide-react") return new Proxy({}, { get: () => noop });
          if (name === "react-hot-toast")
            return { __esModule: true, default: { error() {}, success() {} } };
          if (name === "axios")
            return {
              __esModule: true,
              default: { isAxiosError: (error) => Boolean(error.isAxiosError) },
            };
          if (name.endsWith("/legacyBoxFee")) return load("shared/legacyBoxFee.ts");
          if (name.endsWith("/api/client")) return { API_BASE_URL: "https://api.test" };
          if (name.endsWith("/customerDrafts")) return load("features/customer/customerDrafts.ts");
          if (name.endsWith("/useCustomerTableSelection"))
            return load("features/customer/useCustomerTableSelection.ts");
          if (name.endsWith("/CustomerDraftReview"))
            return load("features/customer/components/CustomerDraftReview.tsx");
          if (name.endsWith("/CustomerEmptyState"))
            return load("features/customer/components/CustomerEmptyState.tsx");
          if (name.endsWith("/CustomerCartContext"))
            return load("features/customer/CustomerCartContext.tsx");
          if (name.endsWith("/customerTypes")) return load("features/customer/customerTypes.ts");
          if (name.endsWith("/customerSessionOrders"))
            return load("features/customer/customerSessionOrders.ts");
          if (name.endsWith("/customerCancellationAlerts"))
            return load("features/customer/customerCancellationAlerts.ts");
          if (name.endsWith("/customerI18n")) return load("features/customer/customerI18n.ts");
          if (name.endsWith("/LanguageContext"))
            return { useLanguage: () => ({ language: "EN", setLanguage() {} }) };
          if (name.endsWith("/settingsApi")) return { getDeliveryFee: api.getDeliveryFee };
          if (name.endsWith("/tableApi")) return { getTableById: api.getTable };
          if (name.endsWith("/orderApi"))
            return { listPublicActiveTableOrders: api.activeOrders, createOrder: api.createOrder };
          if (name.endsWith("/modifierApi")) return { getMenuItemModifiers: api.modifiers };
          if (name.endsWith("/customerMenuStore"))
            return {
              loadCustomerMenu: api.menu,
              invalidateCustomerMenuCache() {},
              getCustomerMenuItemFromCache: (id) => ({
                id,
                nameEn: "Tea",
                nameMy: "Tea",
                nameTh: "Tea",
                price: 10,
                isActive: true,
                isAvailable: true,
              }),
              getActiveAddOnsFromMenuItem: () => [],
              getCustomerMenuItemModifiersFromCache: () => [],
            };
          if (name.endsWith("/menuApi"))
            return {
              getMenuById: async () => {
                throw Error("Unexpected menu fallback");
              },
            };
          if (name.endsWith("/addonApi")) return { getMenuItemAddOns: async () => [] };
          if (name.endsWith("/deliverySession"))
            return {
              getDeliverySession: () => ({ id: "simulated-delivery", code: "D-TEST" }),
              getDeliverySessionDetails: () => null,
              rememberDeliverySessionOrder() {},
            };
          if (name.endsWith("/socket"))
            return {
              createAppSocket: () => {
                const callbacks = new Map();
                api.sockets.push(callbacks);
                return {
                  on: (event, callback) => callbacks.set(event, callback),
                  off: (event) => callbacks.delete(event),
                  connect() {},
                  callbacks,
                };
              },
              destroyAppSocket: (socket) => socket.callbacks.clear(),
            };
          if (name.endsWith("/errors")) return { getErrorMessage: (error) => error.message };
          if (name.endsWith("/format")) return { formatCurrency: (value) => String(value) };
          if (name.endsWith("/menuViewPreference"))
            return { useMenuViewPreference: () => ["list", () => {}] };
          if (name.endsWith("/StickyCheckoutFooter"))
            return load("features/customer/components/StickyCheckoutFooter.tsx");
          if (name.endsWith("/CustomerHeader"))
            return load("features/customer/components/CustomerHeader.tsx");
          if (name.endsWith("/stripeApi")) return {checkoutKey:()=>null};
          const visual = name.split("/").at(-1);
          if (
            [
              "StripeCustomerPayment",
              "CustomerShell",
              "CustomerHeader",
              "CustomerLoadingSkeleton",
              "BottomNav",
              "CategoryPill",
              "CustomerFoodCard",
              "MenuViewToggle",
              "QuantitySelector",
            ].includes(visual)
          )
            return { [visual]: visual === "CustomerShell" ? wrapper : noop };
          throw Error(`Unexpected dependency: ${name}`);
        },
      },
      { filename: path.pathname },
    );
    return exports;
  };
  return load;
}

const memory = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
};
async function mount(initial = pathFor(table5), overrides = {}) {
  const sent = [];
  const tableCalls = [];
  const activeCalls = [];
  const api = {
    sockets: [],
    getDeliveryFee: overrides.getDeliveryFee ?? (async () => 10),
    getTable: async (id) => {
      tableCalls.push(id);
      return overrides.getTable ? overrides.getTable(id) : id === table5.id ? table5 : table6;
    },
    activeOrders: async (id) => {
      activeCalls.push(id);
      return overrides.activeOrders ? overrides.activeOrders(id) : [];
    },
    menu: async () => (overrides.menu ? overrides.menu() : menu),
    modifiers: async () => (overrides.modifiers ? overrides.modifiers() : []),
    createOrder: async (payload, key) => {
      sent.push({ payload, key });
      return overrides.createOrder
        ? overrides.createOrder(payload, key)
        : { id: crypto.randomUUID(), ...payload };
    },
  };
  const load = modules(api);
  const { CustomerCartProvider, useCustomerCart } = load(
    "features/customer/CustomerCartContext.tsx",
  );
  const { CustomerMenuPage } = load("features/customer/pages/CustomerMenuPage.tsx");
  const { CustomerOrderModePage } = load("features/customer/pages/CustomerOrderModePage.tsx");
  const { CustomerCheckoutPage } = load("features/customer/pages/CustomerCheckoutPage.tsx");
  const { CustomerMenuDetailPage } = load("features/customer/pages/CustomerMenuDetailPage.tsx");
  const { CustomerOrdersPage } = load("features/customer/pages/CustomerOrdersPage.tsx");
  let current;
  let navigate;
  let location;
  function Probe() {
    current = useCustomerCart();
    navigate = router.useNavigate();
    location = router.useLocation();
    return null;
  }
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await flush(() =>
    root.render(
      React.createElement(
        CustomerCartProvider,
        { storage: overrides.nativeStorage ? undefined : (overrides.storage ?? memory()) },
        React.createElement(
          router.MemoryRouter,
          { initialEntries: [initial] },
          React.createElement(Probe),
          React.createElement(
            router.Routes,
            null,
            React.createElement(router.Route, {
              path: "/waiter",
              element: React.createElement(CustomerOrderModePage),
            }),
            React.createElement(router.Route, {
              path: "/waiter/menu",
              element: React.createElement(CustomerMenuPage),
            }),
            React.createElement(router.Route, {
              path: "/waiter/menu/:id",
              element: React.createElement(CustomerMenuDetailPage),
            }),
            React.createElement(router.Route, {
              path: "/delivery/menu",
              element: React.createElement(CustomerMenuPage),
            }),
            React.createElement(router.Route, {
              path: "/delivery/checkout",
              element: React.createElement(CustomerCheckoutPage),
            }),
            React.createElement(router.Route, {
              path: "/customer/checkout",
              element: React.createElement(CustomerCheckoutPage),
            }),
            React.createElement(router.Route, {
              path: "/customer/orders",
              element: React.createElement(CustomerOrdersPage),
            }),
            React.createElement(router.Route, { path: "*", element: null }),
          ),
        ),
      ),
    ),
  );
  return {
    sent,
    tableCalls,
    activeCalls,
    element,
    get context() {
      return current;
    },
    get location() {
      return location;
    },
    go: (path, options) => flush(() => navigate(path, options)),
    emit: (event) => flush(() => api.sockets.forEach((callbacks) => callbacks.get(event)?.())),
    add: (item = draft()) => flush(() => current.addToCart(item)),
    setTable: (table) =>
      flush(() => {
        const epoch = current.store.select({ mode: "DINE_IN", source: "TABLE", tableId: table.id });
        current.store.resolveSelection(epoch, table);
      }),
    submit: () =>
      flush(() => {
        const button = [...element.querySelectorAll("button")].find((button) =>
          ["Place Order", "Retry retained order"].includes(button.textContent),
        );
        assert(button && !button.disabled, "checkout submit must be enabled");
        button.click();
      }),
    close: async () => {
      await flush(() => root.unmount());
      element.remove();
    },
  };
}
after(() => dom.window.close());

const button = (app, text) =>
  [...app.element.querySelectorAll("button")].find((node) => node.textContent === text);
const click = (app, text) =>
  flush(() => {
    const node = button(app, text);
    assert(node && !node.disabled, text);
    node.click();
  });

for (const [first, second] of [
  [table5, table6],
  [table6, table5],
]) {
  test(`${first.name} → ${second.name}: drafts stay separate and Back/Forward restore the correct items`, async () => {
    const app = await mount(pathFor(first));
    try {
      await app.add(draft(2));
      await app.go(pathFor(second));
      assert.equal(app.context.tableId, second.id);
      assert.equal(app.context.cart.length, 0);
      await app.add(draft(3));
      await app.go(-1);
      assert.equal(app.context.tableId, first.id);
      assert.equal(app.context.cart[0].quantity, 2);
      await app.go(1);
      assert.equal(app.context.tableId, second.id);
      assert.equal(app.context.cart[0].quantity, 3);
      await app.go("/customer/checkout");
      await app.submit();
      assert.equal(app.sent[0].payload.tableId, second.id);
      assert.equal(app.sent[0].payload.items[0].quantity, 3);
      await app.go(pathFor(first));
      assert.equal(app.context.cart[0].quantity, 2);
    } finally {
      await app.close();
    }
  });
}

test("delayed metadata cannot alter Table6 after menu unmounts for checkout", async () => {
  const old = deferred();
  const app = await mount(pathFor(table5), {
    getTable: (id) => (id === table5.id ? old.promise : table6),
  });
  try {
    assert.equal(app.context.orderingReady, false);
    await app.add();
    assert.equal(app.context.cart.length, 0);
    await app.go(pathFor(table6));
    await app.add();
    await app.go("/customer/checkout");
    await flush(() => old.resolve(table5));
    assert.equal(app.context.tableId, table6.id);
    assert.equal(app.context.table.name, table6.name);
    await app.submit();
    assert.equal(app.sent[0].payload.tableId, table6.id);
  } finally {
    old.resolve(table5);
    await app.close();
  }
});

test("delayed active orders never restore the previous table or overwrite active history", async () => {
  const old = deferred();
  const app = await mount(pathFor(table6), {
    activeOrders: (id) => (id === table6.id ? old.promise : []),
  });
  try {
    await app.go(pathFor(table5));
    await app.add();
    await flush(() => old.resolve([]));
    assert.equal(app.context.tableId, table5.id);
    assert.equal(app.context.cart.length, 1);
    await app.go("/customer/orders");
    assert.equal(app.activeCalls.at(-1), table5.id);
  } finally {
    old.resolve([]);
    await app.close();
  }
});

test("mode page hides stale names and disables dine-in until the new UUID is validated", async () => {
  const next = deferred();
  const app = await mount(`/waiter?tableId=${table5.id}`, {
    getTable: (id) => (id === table6.id ? next.promise : table5),
  });
  try {
    await app.go(`/waiter?tableId=${table6.id}`);
    let choose = [...app.element.querySelectorAll("button")].find((node) =>
      node.textContent.includes("Dine"),
    );
    assert(choose.disabled);
    assert.equal(app.context.table, null);
    await flush(() => next.resolve(table6));
    choose = [...app.element.querySelectorAll("button")].find((node) =>
      node.textContent.includes("Dine"),
    );
    assert(!choose.disabled);
    await flush(() => choose.click());
    assert.equal(app.context.tableId, table6.id);
    assert.equal(app.context.table.name, table6.name);
  } finally {
    next.resolve(table6);
    await app.close();
  }
});

test("mismatched metadata or failed lookup cannot authorize ordering", async () => {
  for (const getTable of [
    () => table6,
    () => {
      throw Error("Unavailable");
    },
  ]) {
    const app = await mount(pathFor(table5), { getTable });
    try {
      assert.equal(app.context.orderingReady, false);
      assert.equal(app.context.table, null);
      await app.add();
      assert.equal(app.context.cart.length, 0);
      assert.equal(app.sent.length, 0);
    } finally {
      await app.close();
    }
  }
});

test("changing table during modifier validation prevents the old submission", async () => {
  const validation = deferred();
  const app = await mount(pathFor(table6), { modifiers: () => validation.promise });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    await app.setTable(table5);
    await flush(() => validation.resolve([]));
    assert.equal(app.sent.length, 0);
    assert.equal(app.context.tableId, table5.id);
    assert.equal(app.context.cart.length, 0);
  } finally {
    validation.resolve([]);
    await app.close();
  }
});

test("changing quantities during validation requires review before any POST", async () => {
  const validation = deferred();
  const app = await mount(pathFor(table5), { modifiers: () => validation.promise });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    await flush(() => app.context.updateQuantity(app.context.cart[0].cartId, 3));
    await flush(() => validation.resolve([]));
    assert.equal(app.sent.length, 0);
    await app.submit();
    assert.equal(app.sent[0].payload.items[0].quantity, 3);
  } finally {
    validation.resolve([]);
    await app.close();
  }
});

test("leaving checkout during validation prevents submission after unmount", async () => {
  const validation = deferred();
  const app = await mount(pathFor(table5), { modifiers: () => validation.promise });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    await app.go(pathFor(table6));
    await flush(() => validation.resolve([]));
    assert.equal(app.sent.length, 0);
    await app.go(pathFor(table5));
    assert.equal(app.context.cart.length, 1);
  } finally {
    validation.resolve([]);
    await app.close();
  }
});

test("legacy/shared localStorage history cannot redirect the active tab's Table5 cart", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add();
    window.localStorage.setItem(
      "pos-platform.customer.sessionOrders.v1",
      JSON.stringify({
        key: `table:${table6.id}`,
        mode: "DINE_IN",
        tableId: table6.id,
        tableName: table6.name,
        source: "TABLE",
        orders: [],
      }),
    );
    await app.go("/customer/orders");
    assert.equal(app.activeCalls.at(-1), table5.id);
    await flush(() => app.element.querySelector('button[aria-label="Go back"]').click());
    assert.equal(app.context.tableId, table5.id);
    assert.equal(app.context.cart.length, 1);
  } finally {
    await app.close();
  }
});

test("two browser-tab stores keep separate active tables and drafts", async () => {
  const one = await mount(pathFor(table5));
  const two = await mount(pathFor(table6));
  try {
    await one.add(draft(2));
    await two.add(draft(4));
    await one.go(pathFor(table6));
    assert.equal(one.context.cart.length, 0);
    assert.equal(two.context.cart[0].quantity, 4);
    await one.go(-1);
    assert.equal(one.context.cart[0].quantity, 2);
  } finally {
    await one.close();
    await two.close();
  }
});

test("draft transfer requires complete review and explicit confirmation", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add(draft(2));
    await app.go(pathFor(table6));
    await click(app, "Review transfer to this table");
    assert(app.element.textContent.includes("2 × Tea"));
    assert(button(app, "Confirm transfer").disabled);
    await flush(() => app.element.querySelector('input[type="checkbox"]').click());
    await click(app, "Confirm transfer");
    assert.equal(app.context.cart[0].quantity, 2);
    await app.go(pathFor(table5));
    assert.equal(app.context.cart.length, 0);
  } finally {
    await app.close();
  }
});

test("lost responses retain the exact table, payload and key across reload without automatic replay", async () => {
  const storage = memory();
  const first = await mount(pathFor(table5), {
    storage,
    createOrder: () => {
      throw Error("Response lost after commit");
    },
  });
  await first.add(draft(2));
  await first.go("/customer/checkout");
  await first.submit();
  const original = JSON.parse(JSON.stringify(first.sent[0]));
  assert(first.context.cartLocked);
  await first.close();
  const retry = await mount("/customer/checkout", { storage });
  try {
    assert.equal(retry.sent.length, 0);
    assert.equal(retry.context.tableId, table5.id);
    await retry.add(draft(9));
    assert.equal(retry.context.cart[0].quantity, 2);
    await retry.submit();
    assert.deepEqual(JSON.parse(JSON.stringify(retry.sent[0])), original);
    await retry.go(pathFor(table5));
    await retry.add();
    await retry.go("/customer/checkout");
    await retry.submit();
    assert.notEqual(
      retry.sent[1].key,
      original.key,
      "a legitimate additional order gets a new key",
    );
  } finally {
    await retry.close();
  }
});

test("uncertain Table5 order cannot transfer or change when another table is selected", async () => {
  const app = await mount(pathFor(table5), {
    createOrder: () => {
      throw Error("Timeout");
    },
  });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    const original = app.sent[0];
    await app.go(pathFor(table6));
    assert.equal(app.context.cart.length, 0);
    assert(button(app, "Review transfer to this table").disabled);
    await app.add(draft(3));
    await app.go(pathFor(table5));
    await app.go("/customer/checkout");
    await app.submit();
    assert.equal(app.sent[1].key, original.key);
    assert.equal(app.sent[1].payload.tableId, table5.id);
    await app.go(pathFor(table6));
    assert.equal(app.context.cart[0].quantity, 3);
  } finally {
    await app.close();
  }
});

test("rapid duplicate clicks under a slow response send one frozen request", async () => {
  const response = deferred();
  const app = await mount(pathFor(table5), {
    createOrder: (payload) => response.promise.then(() => ({ id: "accepted", ...payload })),
  });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await flush(() => {
      const node = button(app, "Place Order");
      node.click();
      node.click();
      node.click();
    });
    assert.equal(app.sent.length, 1);
    await flush(() => response.resolve());
    assert.equal(app.context.cart.length, 0);
  } finally {
    response.resolve();
    await app.close();
  }
});

test("definitive first validation rejection unlocks the unchanged draft for correction", async () => {
  const app = await mount(pathFor(table5), {
    createOrder: () => {
      const error = Error("Invalid order");
      error.isAxiosError = true;
      error.response = { status: 400, data: { success: false } };
      throw error;
    },
  });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    assert.equal(app.context.cartLocked, false);
    assert.equal(app.context.cart.length, 1);
    await app.add();
    assert.equal(app.context.cart[0].quantity, 2);
  } finally {
    await app.close();
  }
});

test("four independent Table5 customers retain separate carts, keys, and concurrent requests", async () => {
  const response = deferred();
  const apps = [];
  try {
    for (let i = 0; i < 4; i++) {
      const app = await mount(pathFor(table5), {
        createOrder: (payload) =>
          response.promise.then(() => ({ id: crypto.randomUUID(), ...payload })),
      });
      apps.push(app);
      await app.add(draft(i + 1));
      await app.go("/customer/checkout");
    }
    for (const app of apps) await app.submit();
    assert.equal(new Set(apps.map((app) => app.sent[0].key)).size, 4);
    assert.deepEqual(
      apps.map((app) => app.sent[0].payload.tableId),
      Array(4).fill(table5.id),
    );
    assert.deepEqual(
      apps.map((app) => app.sent[0].payload.items[0].quantity),
      [1, 2, 3, 4],
    );
    await flush(() => response.resolve());
    assert(apps.every((app) => app.context.cart.length === 0));
  } finally {
    response.resolve();
    for (const app of apps) await app.close();
  }
});

test("menu socket refreshes cannot change the current table or restore a previous draft", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add(draft(2));
    await app.go(pathFor(table6));
    await app.add(draft(3));
    const lookups = app.tableCalls.length;
    await app.emit("menu-updated");
    await flush(() => new Promise((resolve) => setTimeout(resolve, 280)));
    assert.equal(app.context.tableId, table6.id);
    assert.equal(app.context.cart[0].quantity, 3);
    assert.equal(app.tableCalls.length, lookups, "menu refresh does not resolve another table");
  } finally {
    await app.close();
  }
});

test("detail URLs resolve their own table instead of preferring old cart context", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add(draft(2));
    await app.go(`/waiter/menu/simulated-tea?tableId=${table6.id}&orderMode=DINE_IN`);
    assert.equal(app.context.tableId, table6.id);
    assert.equal(app.context.cart.length, 0);
    await flush(() => app.element.querySelector('button[aria-label="Go back"]').click());
    assert.equal(app.context.tableId, table6.id);
    await app.go(pathFor(table5));
    assert.equal(app.context.cart[0].quantity, 2);
  } finally {
    await app.close();
  }
});

test("a late accepted response clears only its original draft and leaves the current table intact", async () => {
  const response = deferred();
  const app = await mount(pathFor(table5), {
    createOrder: (payload) => response.promise.then(() => ({ id: "late", ...payload })),
  });
  try {
    await app.add(draft(2));
    await app.go("/customer/checkout");
    await app.submit();
    await app.go(pathFor(table6));
    await app.add(draft(3));
    await flush(() => response.resolve());
    assert.equal(app.context.tableId, table6.id);
    assert.equal(app.context.cart[0].quantity, 3);
    assert.equal(app.location.pathname, "/waiter/menu");
    await app.go(pathFor(table5));
    assert.equal(app.context.cart.length, 0);
  } finally {
    response.resolve();
    await app.close();
  }
});

test("storage failure prevents POST and leaves the draft available for staff reconciliation", async () => {
  const storage = {
    getItem: () => null,
    setItem: () => {
      throw Error("Quota");
    },
  };
  const app = await mount(pathFor(table5), { storage });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    assert.equal(app.sent.length, 0);
    assert.equal(app.context.cart.length, 1);
    assert.equal(app.context.cartLocked, false);
    assert(app.element.textContent.includes("No request was sent"));
  } finally {
    await app.close();
  }
});

test("corrupt persisted drafts fail closed without deleting the retained data", async () => {
  let writes = 0;
  const app = await mount(pathFor(table5), {
    storage: {
      getItem: () => "{corrupt",
      setItem: () => {
        writes++;
      },
    },
  });
  try {
    assert.equal(app.context.orderingReady, false);
    assert.equal(app.sent.length, 0);
    assert.equal(writes, 0);
    assert(app.element.textContent.includes("reconcile pending orders"));
  } finally {
    await app.close();
  }
});

test("browser page restoration revalidates identity before allowing a new order", async () => {
  const app = await mount(pathFor(table5));
  try {
    const before = app.tableCalls.length;
    await flush(() =>
      window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })),
    );
    assert.equal(app.tableCalls.length, before + 1);
    assert.equal(app.context.tableId, table5.id);
  } finally {
    await app.close();
  }
});

const fill = (app, selector, value) =>
  flush(() => {
    const input = app.element.querySelector(selector);
    assert(input, selector);
    const prototype =
      input.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
test("a closed table QR shows an unavailable screen without either order choice", async () => {
  const app = await mount(`/waiter?tableId=${table5.id}`, {
    getTable: async () => ({ ...table5, isActive: false }),
  });
  try {
    assert.match(app.element.textContent, /Table5 is currently closed for ordering/);
    assert.doesNotMatch(app.element.textContent, /Dine In|Take Away/);
    assert.ok(app.element.querySelector('a[href="/"]'));
    assert.equal(app.sent.length, 0);
  } finally {
    await app.close();
  }
});

test("a direct takeaway menu link from a closed table cannot take an order", async () => {
  const app = await mount(`/waiter/menu?tableId=${table5.id}&orderMode=TAKEAWAY`, {
    getTable: async () => ({ ...table5, isActive: false }),
  });
  try {
    assert.equal(app.context.orderingReady, false);
    assert.match(app.element.textContent, /closed for ordering/);
    assert.equal(app.sent.length, 0);
  } finally {
    await app.close();
  }
});

for (const mode of ["TAKEAWAY", "DELIVERY"]) {
  test(`${mode} keeps its existing customer submission contract`, async () => {
    const app = await mount(
      mode === "DELIVERY"
        ? "/delivery/menu?orderMode=DELIVERY"
        : `/waiter/menu?tableId=${table5.id}&orderMode=TAKEAWAY`,
    );
    try {
      await app.add();
      await app.go(mode === "DELIVERY" ? "/delivery/checkout" : "/customer/checkout");
      await fill(app, 'input[placeholder*="name"]', "Simulated customer");
      if (mode === "DELIVERY") await fill(app, "textarea[required]", "Simulated address");
      await app.submit();
      assert.equal(app.sent.length, 1);
      assert.equal(app.sent[0].payload.orderType, mode);
      assert.equal(app.sent[0].payload.tableId, mode === "TAKEAWAY" ? table5.id : null);
      if (mode === "DELIVERY") {
        assert.equal(app.sent[0].payload.deliverySessionId, "simulated-delivery");
        assert.equal(app.sent[0].payload.deliveryFee, 10);
      } else assert.equal(app.sent[0].payload.customerName, "Simulated customer");
    } finally {
      await app.close();
    }
  });
}

test("late invalid modifier results cannot navigate a newer table back to the old one", async () => {
  const validation = deferred();
  const app = await mount(pathFor(table5), { modifiers: () => validation.promise });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    await app.go(pathFor(table6));
    await flush(() =>
      validation.resolve([
        {
          minSelection: 1,
          maxSelection: 1,
          modifierGroup: { nameEn: "Spice", options: [{ id: "required-option" }] },
        },
      ]),
    );
    assert.equal(app.sent.length, 0);
    assert.equal(app.context.tableId, table6.id);
    assert.equal(app.location.pathname, "/waiter/menu");
    assert(app.location.search.includes(table6.id));
  } finally {
    validation.resolve([]);
    await app.close();
  }
});

test("failed completion persistence retains the accepted intent and never says no request was sent", async () => {
  const values = new Map();
  let fail = false;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw Error("Quota");
      values.set(key, value);
    },
  };
  let first = true;
  const app = await mount(pathFor(table5), {
    storage,
    createOrder: (payload) => {
      if (first) {
        first = false;
        fail = true;
      }
      return { id: "accepted-once", ...payload };
    },
  });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    assert(app.context.cartLocked);
    assert.equal(app.sent.length, 1);
    assert(
      !app.element.querySelector('[role="alert"]').textContent.includes("No request was sent"),
    );
    fail = false;
    await app.submit();
    assert.equal(app.sent[1].key, app.sent[0].key);
    assert.equal(app.context.cart.length, 0);
  } finally {
    fail = false;
    await app.close();
  }
});

test("definitive first stock rejection preserves normal correction and a new reviewed intent", async () => {
  let attempts = 0;
  const app = await mount(pathFor(table5), {
    createOrder: (payload) => {
      if (attempts++ === 0) {
        const error = Error("Stock changed");
        error.isAxiosError = true;
        error.response = {
          status: 409,
          data: {
            code: "STOCK_CONFLICT",
            stockConflicts: [
              { menuItemId: "simulated-tea", availableQuantity: 1, action: "REDUCE_QUANTITY" },
            ],
          },
        };
        throw error;
      }
      return { id: "stock-corrected", ...payload };
    },
  });
  try {
    await app.add(draft(3));
    await app.go("/customer/checkout");
    await app.submit();
    assert.equal(app.context.cartLocked, false);
    assert.equal(app.context.cart[0].quantity, 1);
    await app.submit();
    assert.notEqual(app.sent[0].key, app.sent[1].key);
    assert.equal(app.sent[1].payload.items[0].quantity, 1);
  } finally {
    await app.close();
  }
});

test("a transfer review cannot overwrite a destination draft changed after review", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add(draft(2));
    await app.go(pathFor(table6));
    await click(app, "Review transfer to this table");
    await app.add(draft(3));
    await flush(() => app.element.querySelector('input[type="checkbox"]').click());
    await click(app, "Confirm transfer");
    assert.equal(app.context.cart[0].quantity, 3);
    assert(app.element.querySelector('[role="alert"]'));
    await app.go(pathFor(table5));
    assert.equal(app.context.cart[0].quantity, 2);
  } finally {
    await app.close();
  }
});

test("legacy mode/history storage cannot assign a table to a fresh empty provider", async () => {
  window.sessionStorage.setItem("pos-platform.customer.orderMode", "DINE_IN");
  window.localStorage.setItem(
    "pos-platform.customer.sessionOrders.v1",
    JSON.stringify({ key: `table:${table6.id}`, mode: "DINE_IN", tableId: table6.id, orders: [] }),
  );
  const app = await mount("/idle");
  try {
    assert.equal(app.context.tableId, null);
    assert.equal(app.context.cart.length, 0);
    assert.equal(app.sent.length, 0);
  } finally {
    await app.close();
  }
});

test("changing to takeaway confirms the order and keeps it out of the active table view", async () => {
  const app = await mount(pathFor(table5), {
    createOrder: (payload) => ({ id: "history-takeaway", ...payload }),
  });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await click(app, "Take Away");
    await fill(app, 'input[placeholder*="name"]', "Simulated customer");
    await app.submit();
    assert.equal(app.sent[0].payload.orderType, "TAKEAWAY");
    assert.equal(app.sent[0].payload.tableId, table5.id);
    assert.equal(app.location.pathname, "/customer/order/success/history-takeaway");
    await app.go("/customer/orders");
    assert(!app.element.textContent.includes("Your submitted order history"));
    assert(!app.element.textContent.includes("history-"));
    assert.equal(app.context.tableId, table5.id);
  } finally {
    await app.close();
  }
});

test("blocked browser storage access fails closed without crashing the ordering app", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, "sessionStorage");
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    get: () => {
      throw Error("Storage blocked");
    },
  });
  let app;
  try {
    app = await mount(pathFor(table5), { nativeStorage: true });
    assert.equal(app.context.orderingReady, false);
    assert.equal(app.sent.length, 0);
    assert(app.element.textContent.includes("reconcile pending orders"));
  } finally {
    if (app) await app.close();
    Object.defineProperty(window, "sessionStorage", descriptor);
  }
});

test("a checkout URL for a different table cannot submit the active draft", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add();
    await app.go(`/customer/checkout?tableId=${table6.id}`);
    assert(button(app, "Place Order").disabled);
    assert.equal(app.sent.length, 0);
    assert.equal(app.context.tableId, table5.id);
    assert(app.element.textContent.includes("does not match this draft"));
  } finally {
    await app.close();
  }
});

test("callbacks captured for an old table cannot mutate a newer table's draft", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add(draft(2));
    const staleAdd = app.context.addToCart;
    await app.go(pathFor(table6));
    await flush(() => staleAdd(draft(9)));
    assert.equal(app.context.cart.length, 0);
    await app.go(pathFor(table5));
    assert.equal(app.context.cart[0].quantity, 2);
  } finally {
    await app.close();
  }
});

test("a cached document cannot resurrect a completed intent or overwrite a newer same-tab draft", async () => {
  const storage = memory();
  const cached = await mount(pathFor(table5), {
    storage,
    createOrder: () => {
      throw Error("Lost response");
    },
  });
  let newer;
  try {
    await cached.add(draft(2));
    await cached.go("/customer/checkout");
    await cached.submit();
    const originalKey = cached.sent[0].key;
    newer = await mount("/customer/checkout", { storage });
    await newer.submit();
    assert.equal(newer.sent[0].key, originalKey);
    await newer.go(pathFor(table6));
    await newer.add(draft(3));
    await newer.close();
    newer = null;
    await flush(() =>
      window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })),
    );
    assert.equal(cached.context.cart.length, 0);
    assert.equal(cached.context.cartLocked, false);
    assert.equal(cached.sent.length, 1, "restoration does not replay the old request");
    await cached.go(pathFor(table6));
    assert.equal(cached.context.cart[0].quantity, 3);
  } finally {
    if (newer) await newer.close();
    await cached.close();
  }
});

test("conflicting unsaved cached drafts fail closed while preserving both versions", async () => {
  const values = new Map();
  let fail = false;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw Error("Quota");
      values.set(key, value);
    },
  };
  const cached = await mount(pathFor(table5), { storage });
  let newer;
  try {
    await cached.add();
    fail = true;
    await cached.add();
    fail = false;
    newer = await mount(pathFor(table5), { storage });
    await newer.add(draft(2));
    await newer.close();
    newer = null;
    const before = values.get("pos-platform.customer.drafts.v1");
    await flush(() =>
      window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })),
    );
    assert.equal(cached.context.orderingReady, false);
    assert.equal(cached.context.cart[0].quantity, 2);
    assert.equal(values.get("pos-platform.customer.drafts.v1"), before);
    assert.equal(cached.sent.length, 0);
    assert(cached.element.textContent.includes("Two versions"));
  } finally {
    fail = false;
    if (newer) await newer.close();
    await cached.close();
  }
});

test("Back to an older checkout entry cannot authorize a different active draft", async () => {
  const app = await mount(pathFor(table5));
  try {
    await app.add(draft(2));
    const oldKey = app.context.draftKey;
    await app.go("/customer/checkout", { state: { orderMode: "DINE_IN", draftKey: oldKey } });
    await app.go(pathFor(table6));
    await app.add(draft(3));
    await app.go(-1);
    assert.equal(app.context.tableId, table6.id);
    assert(button(app, "Place Order").disabled);
    assert.equal(app.sent.length, 0);
    assert.notEqual(app.context.draftKey, oldKey);
    await app.go(pathFor(table5));
    assert.equal(app.context.cart[0].quantity, 2);
  } finally {
    await app.close();
  }
});

test("URL changes during validation require review before a request can be sent", async () => {
  const validation = deferred();
  const app = await mount(pathFor(table5), { modifiers: () => validation.promise });
  try {
    await app.add();
    await app.go("/customer/checkout");
    await app.submit();
    await app.go(`/customer/checkout?tableId=${table6.id}`);
    await flush(() => validation.resolve([]));
    assert.equal(app.sent.length, 0);
    assert.equal(app.context.cart[0].quantity, 1);
    assert.equal(app.context.tableId, table5.id);
  } finally {
    validation.resolve([]);
    await app.close();
  }
});

test("delivery refuses to submit without a quote and preserves a free quote on retry", async () => {
  let calls = 0;
  const app = await mount("/delivery/menu?orderMode=DELIVERY", {
    getDeliveryFee: async (id) => {
      assert.equal(id, "simulated-delivery");
      if (++calls === 1) throw new Error("offline");
      return 0;
    },
  });
  try {
    await app.add();
    await app.go("/delivery/checkout");
    assert.match(app.element.textContent, /Unable to check the delivery fee/);
    const retry = Array.from(app.element.querySelectorAll("button")).find(
      (button) => button.textContent === "Try again",
    );
    assert.equal(app.element.textContent.includes("Place Order"), false);
    await flush(() => retry.click());
    await fill(app, 'input[placeholder*="name"]', "Simulated customer");
    await fill(app, "textarea[required]", "Simulated address");
    await app.submit();
    assert.equal(app.sent.length, 1);
    assert.equal(app.sent[0].payload.deliveryFee, 0);
  } finally {
    await app.close();
  }
});

test("a stale delivery quote unlocks the same cart and requires a second confirmation", async () => {
  let fee = 3.75;
  const app = await mount("/delivery/menu?orderMode=DELIVERY", {
    getDeliveryFee: async () => fee,
    createOrder: async (payload) => {
      if (payload.deliveryFee === fee) return { ...payload, id: "accepted", status: "PENDING" };
      throw Object.assign(new Error("Delivery fee changed"), {
        isAxiosError: true,
        response: { status: 409, data: { code: "DELIVERY_FEE_CHANGED" } },
      });
    },
  });
  try {
    await app.add();
    await app.go("/delivery/checkout");
    await fill(app, 'input[placeholder*="name"]', "Simulated customer");
    await fill(app, "textarea[required]", "Simulated address");
    fee = 6;
    await app.submit();
    assert.equal(app.sent.length, 1);
    assert.equal(app.sent[0].payload.deliveryFee, 3.75);
    assert.equal(app.context.cartLocked, false);
    assert.equal(app.context.cart.length, 1);
    await app.submit();
    assert.equal(app.sent[1].payload.deliveryFee, 6);
    assert.notEqual(app.sent[1].key, app.sent[0].key);
  } finally {
    await app.close();
  }
});
