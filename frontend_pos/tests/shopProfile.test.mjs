import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<html><body></body></html>", { url: "https://admin.example.test" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
const shared = await sharedUiLoader(React, jsx);
const Dialog = await import("@radix-ui/react-dialog");
after(() => dom.window.close());
const flush = (action) =>
  React.act(async () => {
    await action?.();
  });

const profile = () => ({
  id: "shop",
  name: "Willow Tea",
  logoUrl: null,
  address: "Fictional Lane",
  phone: "0000000001",
  email: null,
  websiteUrl: null,
  mapLink: null,
  facebookLink: null,
  taxId: "DEMO",
  showPublicPrices: false,
  wifiSsid: "Willow Guest",
  wifiPassword: "fictional-wifi-password",
  publishGuestWifi: false,
  receiptHeader: null,
  receiptFooter: null,
});

async function mount(api, branding, sidebar) {
  const cache = new Map();
  function load(path) {
    if (cache.has(path)) return cache.get(path);
    const exports = {};
    cache.set(path, exports);
    const code = ts.transpileModule(
      readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8"),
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
      document,
      window,
      FormData,
      URL,
      require(name) {
        if (/\/shared\/ui\//.test(name)) return shared(name);
        if (name.endsWith("/shared/BrandImage")) return load("shared/BrandImage.tsx");
        if (name.endsWith("/shared/imageUpload")) return load("shared/imageUpload.ts");
        if (name === "react") return React;
        if (name === "@radix-ui/react-dialog") return Dialog;
        if (name === "react-router-dom" && sidebar) return sidebar.router;
        if (name.endsWith("/authStore") && sidebar)
          return {
            useAuthStore: (selector = (state) => state) =>
              selector({ user: { role: sidebar.role } }),
          };
        if (name.endsWith("/LanguageContext")) return { useLanguage: () => ({ language: "EN" }) };
        if (name.endsWith("/inventoryApi")) return api;
        if (name === "./staffWorkflow") return load("features/admin/layout/staffWorkflow.ts");
        if (name.endsWith("/RestaurantSwitchControl"))
          return { RestaurantSwitchControl: () => null };
        if (name === "./shopBrand") return load("features/admin/layout/shopBrand.ts");
        if (name === "react/jsx-runtime") return jsx;
        if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
        if (name.endsWith("/shared/presentation")) return load("shared/presentation.ts");
        if (name.endsWith("/showcaseCopy")) return load("features/customer/showcaseCopy.ts");
        if (name.endsWith("/layout/shopBrand")) return { useShopBrand: () => branding };
        if (name === "react-hot-toast")
          return { __esModule: true, default: { success() {}, error() {} } };
        if (name.endsWith("/settingsApi")) return load("api/settingsApi.ts");
        if (name.endsWith("/uploadApi")) return load("api/uploadApi.ts");
        if (name.endsWith("/config/product")) return load("config/product.ts");
        if (name.endsWith("/shared/shopProfile")) return load("shared/shopProfile.ts");
        if (name.endsWith("/utils/errors")) return { getErrorMessage: (_, fallback) => fallback };
        if (name === "./client" || name.endsWith("/api/client"))
          return { api, API_BASE_URL: "https://api.example.test" };
        throw new Error(`Unexpected dependency ${name}`);
      },
    });
    return exports;
  }
  const Card = sidebar
    ? sidebar.navbar
      ? load("features/admin/layout/Navbar.tsx").Navbar
      : load("features/admin/layout/Sidebar.tsx").Sidebar
    : branding
      ? load("features/admin/components/BrandingCard.tsx").BrandingCard
      : load("features/admin/components/ShopProfileCard.tsx").ShopProfileCard;
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  function StaffView() {
    const [open, setOpen] = React.useState(false);
    const navbar = sidebar.mobile || sidebar.navbar;
    return React.createElement(
      Dialog.Root,
      { open, onOpenChange: setOpen },
      navbar && React.createElement(load("features/admin/layout/Navbar.tsx").Navbar),
      !sidebar.navbar &&
        React.createElement(Card, {
          isMobileOpen: open,
          isDesktopExpanded: sidebar.expanded,
          onDesktopToggle: () => {},
          onMobileClose: () => setOpen(false),
        }),
    );
  }
  const content = sidebar
    ? React.createElement(
        sidebar.router.MemoryRouter,
        { initialEntries: [sidebar.path] },
        React.createElement(
          load("features/admin/layout/shopBrand.ts").ShopBrandContext.Provider,
          { value: branding },
          React.createElement(StaffView),
        ),
      )
    : React.createElement(Card);
  await flush(() =>
    root.render(
      sidebar
        ? React.createElement(
            load("features/admin/layout/staffWorkflow.ts").StaffWorkflowContext.Provider,
            { value: { settings: sidebar.settings } },
            content,
          )
        : content,
    ),
  );
  return {
    element,
    load,
    close: async () => {
      await flush(() => root.unmount());
      element.remove();
    },
  };
}
const input = async (view, field, value) =>
  flush(() => {
    const element = view.element.querySelector(`#shop-${field}`);
    const prototype =
      element.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, value);
    element.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
const submit = (view) =>
  flush(() =>
    view.element
      .querySelector("form")
      .dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })),
  );

test("shop editor loads the admin profile, saves edited fields, and reloads persisted values", async () => {
  let saved = profile();
  const writes = [];
  const api = {
    get: async (path) => {
      assert.equal(path, "/api/v1/settings/shop/admin");
      return { data: { data: saved } };
    },
    patch: async (path, patch) => {
      assert.equal(path, "/api/v1/settings/shop");
      writes.push(JSON.parse(JSON.stringify(patch)));
      saved = { ...saved, ...patch };
      return { data: { data: saved } };
    },
  };
  let view = await mount(api);
  try {
    assert.equal(view.element.querySelector('button[type="submit"]').disabled, true);
    assert.equal(view.element.querySelector("#shop-wifiPassword").type, "password");
    await input(view, "name", "Juniper Café");
    await input(view, "receiptFooter", "Thanks <script>not markup</script>");
    assert.equal(view.element.querySelector('[aria-label="Receipt profile preview"] script'), null);
    await submit(view);
    assert.deepEqual(writes, [
      { name: "Juniper Café", receiptFooter: "Thanks <script>not markup</script>" },
    ]);
    assert.equal(saved.showPublicPrices, false);
    assert.equal(view.element.querySelector('button[type="submit"]').disabled, true);
    await view.close();
    view = await mount(api);
    assert.equal(view.element.querySelector("#shop-name").value, "Juniper Café");
    assert.match(
      view.element.querySelector('[aria-label="Receipt profile preview"]').textContent,
      /Thanks <script>not markup<\/script>/,
    );
  } finally {
    await view.close();
  }
});

test("failed loading offers retry instead of enabling a default profile that could overwrite saved data", async () => {
  let reads = 0;
  const view = await mount({
    get: async () => {
      if (++reads === 1) throw new Error("offline");
      return { data: { data: profile() } };
    },
  });
  try {
    assert.match(view.element.querySelector('[role="alert"]').textContent, /Unable to load/);
    assert.equal(view.element.querySelector('button[type="submit"]'), null);
    await flush(() => view.element.querySelector("button").click());
    assert.equal(view.element.querySelector("#shop-name").value, "Willow Tea");
  } finally {
    await view.close();
  }
});

test("a failed save retains the draft and discard restores the loaded profile", async () => {
  const view = await mount({
    get: async () => ({ data: { data: profile() } }),
    patch: async () => {
      throw new Error("offline");
    },
  });
  try {
    await input(view, "name", "Draft café");
    await submit(view);
    assert.match(view.element.querySelector('[role="alert"]').textContent, /Unable to save/);
    assert.equal(view.element.querySelector("#shop-name").value, "Draft café");
    await flush(() =>
      [...view.element.querySelectorAll("button")]
        .find((b) => b.textContent === "Discard changes")
        .click(),
    );
    assert.equal(view.element.querySelector("#shop-name").value, "Willow Tea");
  } finally {
    await view.close();
  }
});

test("logo upload and explicit guest Wi-Fi sharing are saved as profile changes", async () => {
  let saved = profile();
  const writes = [];
  const view = await mount({
    get: async () => ({ data: { data: saved } }),
    post: async (path, body) => {
      assert.equal(path, "/api/v1/uploads/image");
      assert.equal(body.get("image").type, "image/png");
      return { data: { data: { url: "/uploads/images/new-logo.png" } } };
    },
    patch: async (_, patch) => {
      writes.push(JSON.parse(JSON.stringify(patch)));
      saved = { ...saved, ...patch };
      return { data: { data: saved } };
    },
  });
  try {
    const file = view.element.querySelector("#shop-logo-file");
    Object.defineProperty(file, "files", {
      value: [new File(["fictional image"], "logo.png", { type: "image/png" })],
      configurable: true,
    });
    await flush(() => file.dispatchEvent(new window.Event("change", { bubbles: true })));
    const share = [...view.element.querySelectorAll('input[type="checkbox"]')].find((el) =>
      el.closest("label").textContent.includes("Share guest"),
    );
    assert.equal(share.checked, false);
    await flush(() => share.click());
    await submit(view);
    assert.deepEqual(writes, [{ logoUrl: "/uploads/images/new-logo.png", publishGuestWifi: true }]);
    assert.equal(
      view.element.querySelector('img[alt="Shop logo preview"]').src,
      "https://api.example.test/uploads/images/new-logo.png",
    );
  } finally {
    await view.close();
  }
});

test("branding preview, discard, failure and publish only change edited presentation fields", async () => {
  const writes = [];
  let saved;
  const brand = { ...profile(), storefrontPreset: "SHOP", brandColor: "#123456" };
  const view = await mount(
    {
      patch: async (path, patch) => {
        assert.equal(path, "/api/v1/settings/shop");
        writes.push({ ...patch });
        if (writes.length === 1) throw Error("offline");
        return { data: { data: { ...brand, ...patch } } };
      },
    },
    {
      brand,
      onSaved: (value) => {
        saved = value;
      },
    },
  );
  const click = (label) =>
    flush(() =>
      Array.from(view.element.querySelectorAll("button"))
        .find((el) => el.textContent === label)
        .click(),
    );
  try {
    await click("Retail");
    await input(view, "heroTitle", "New shoes");
    assert.match(view.element.textContent, /New shoes/);
    assert.match(view.element.textContent, /Browse products/);
    await click("Discard");
    assert.doesNotMatch(view.element.textContent, /New shoes/);
    assert.equal(writes.length, 0);
    await click("Retail");
    await input(view, "heroTitle", "New shoes");
    await submit(view);
    assert.ok(view.element.querySelector("[role=alert]"));
    assert.equal(saved, undefined);
    await submit(view);
    assert.deepEqual(writes[1], { storefrontPreset: "RETAIL", heroTitle: "New shoes" });
    assert.equal(saved.brandColor, brand.brandColor);
    assert.equal(saved.heroTitle, "New shoes");
  } finally {
    await view.close();
  }
});

test("food service stays reachable in every preset and permissions stay role-specific", async () => {
  const router = await import("react-router-dom");
  const pathsByRole = new Map();
  const layouts = Object.entries({ FOOD: "Menu", RETAIL: "Products", SHOP: "Catalog" }).flatMap(
    ([preset, label]) =>
      ["ADMIN", "WAITER"].flatMap((role) =>
        [true, false].map((expanded) => ({ preset, label, role, expanded })),
      ),
  );
  const workflows = [
    { tableOrdering: true, automaticKitchen: true },
    { tableOrdering: false, automaticKitchen: true },
    { tableOrdering: false, automaticKitchen: false, stockedProductDefault: true },
    { tableOrdering: false, automaticKitchen: false, stockedProductDefault: false },
    { tableOrdering: true, automaticKitchen: true, stockedProductDefault: true },
    { tableOrdering: true, automaticKitchen: false },
  ];
  for (const { preset, label, role, expanded, settings } of layouts.flatMap((layout) =>
    workflows.map((settings) => ({ ...layout, settings })),
  )) {
    const view = await mount(
      {},
      { brand: { ...profile(), storefrontPreset: preset } },
      { router, role, expanded, path: "/admin/orders", settings },
    );
    try {
      const entry = (id) => view.element.querySelector('a[href="/admin/' + id + '"]');
      assert.equal(entry("menu").getAttribute("aria-label"), label);
      const paths = Array.from(view.element.querySelectorAll('a[href^="/admin/"]'), (link) =>
        link.getAttribute("href"),
      ).sort();
      assert.equal(new Set(paths).size, paths.length, "Each staff shortcut appears once");
      if (!pathsByRole.has(role)) pathsByRole.set(role, paths);
      assert.deepEqual(paths, pathsByRole.get(role), `${role} links changed for ${preset}`);
      for (const id of [
        "orders",
        "manual-order",
        "categories",
        "customizations",
        "kitchen",
        "tables",
        "menu",
      ])
        assert.ok(entry(id));
      for (const id of [
        "reports",
        "settings",
        "expenses",
        "inventory",
        "inventory-fifo",
        "product-stock",
        "purchase-orders",
        "suppliers",
        "customers",
        "cash-shifts",
        "staff-activity",
        "daily-specials",
        "staff-consumption",
        "dashboard",
      ])
        assert.equal(Boolean(entry(id)), role === "ADMIN");
      assert.equal(
        entry("manual-order").getAttribute("aria-label"),
        !settings.tableOrdering && !settings.automaticKitchen ? "New sale" : "New order",
      );
      assert.equal(entry("tables").closest("details") === null, settings.tableOrdering);
      if (role === "ADMIN") {
        assert.equal(
          entry("product-stock").closest("details") === null,
          !!settings.stockedProductDefault,
        );
        const retail =
          settings.stockedProductDefault && !settings.tableOrdering && !settings.automaticKitchen;
        assert.equal(
          entry("inventory").closest("details").querySelector("summary").textContent,
          retail ? "Food service" : "Stock",
        );
        assert.equal(
          entry("suppliers").closest("details").querySelector("summary").textContent,
          "Stock",
        );
      }
      const group = entry("kitchen").closest("details");
      if (settings.automaticKitchen) assert.equal(group, null);
      else {
        assert.equal(group.open, !expanded);
        if (expanded) {
          await flush(() => group.querySelector("summary").click());
          assert.equal(group.open, true);
        }
      }
    } finally {
      await view.close();
    }
  }
});

test("only administrators fetch or see ingredient reminders", async () => {
  const router = await import("react-router-dom");
  for (const role of ["WAITER", "ADMIN"]) {
    let requests = 0;
    const view = await mount(
      {
        listLowStock: async () => {
          requests++;
          return [];
        },
      },
      {},
      { router, navbar: true, role, path: "/admin/orders" },
    );
    try {
      const bell = view.element.querySelector('[aria-label="View low-stock notifications"]');
      assert.equal(Boolean(bell), role === "ADMIN");
      assert.equal(requests, role === "ADMIN" ? 1 : 0);
      if (bell) {
        await flush(() => bell.click());
        assert.equal(requests, 2);
      }
    } finally {
      await view.close();
    }
  }
});

test("mobile navigation keeps inactive groups folded after desktop collapse and closes with Escape and links", async () => {
  const restore = installDialogDom(window);
  const router = await import("react-router-dom");
  const view = await mount(
    { listLowStock: async () => [] },
    { brand: profile() },
    {
      router,
      role: "ADMIN",
      expanded: false,
      mobile: true,
      path: "/admin/purchase-orders",
      settings: { tableOrdering: false, automaticKitchen: false, stockedProductDefault: true },
    },
  );
  const trigger = view.element.querySelector('[aria-label="Toggle menu"]');
  const dialog = () => document.querySelector('[role="dialog"]');
  try {
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    await flush(() => trigger.click());
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    const link = (name) => dialog().querySelector('a[href="/admin/' + name + '"]');
    assert.ok(dialog().querySelector('button[aria-label="Close sidebar"]'));
    assert.equal(link("purchase-orders").closest("details").open, true);
    assert.equal(link("kitchen").closest("details").open, false);
    assert.equal(link("product-stock").closest("details"), null);
    await flush(() =>
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    assert.ok(!dialog());
    await flush(() => new Promise((resolve) => setTimeout(resolve, 10)));
    assert.ok(document.activeElement === trigger);
    await flush(() => trigger.click());
    await flush(() => link("orders").click());
    assert.ok(!dialog());
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
  } finally {
    await view.close();
    await new Promise((resolve) => setTimeout(resolve, 10));
    restore();
  }
});

test("failed reminder reads cannot look stocked or replace newer ingredient counts", async () => {
  const router = await import("react-router-dom");
  let calls = 0,
    resolveFirst;
  const view = await mount(
    {
      listLowStock: async () => {
        calls++;
        if (calls === 1)
          return new Promise((resolve) => {
            resolveFirst = resolve;
          });
        if (calls === 2) throw Error("offline");
        return [{ id: "item", name: "Flour", minimum_stock: 2, current_stock: 1, unit: "kg" }];
      },
    },
    {},
    { router, navbar: true, role: "ADMIN", path: "/admin/orders" },
  );
  const action = (name) =>
    [...view.element.querySelectorAll("button")].find((el) => el.textContent.trim() === name);
  try {
    const bell = view.element.querySelector('[aria-label="View low-stock notifications"]');
    await flush(() => bell.click());
    assert.doesNotMatch(
      view.element.textContent,
      /No low-stock ingredients|0 items need attention/,
    );
    assert.match(view.element.textContent, /Unable to load/);
    assert.ok(!action("Save photo") || action("Save photo").disabled);
    await flush(() => action("Retry").click());
    await flush(() => resolveFirst([]));
    assert.match(view.element.textContent, /Flour/);
    await flush(() => action("Restock").click());
    assert.equal(bell.getAttribute("aria-expanded"), "false");
  } finally {
    await view.close();
  }
});
