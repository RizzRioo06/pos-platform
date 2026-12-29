import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<html><body></body></html>", { url: "https://menu.test/" });
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "Element",
  "Node",
  "NodeFilter",
  "MutationObserver",
  "CustomEvent",
  "DocumentFragment",
]) {
  globalThis[key] = key === "window" ? dom.window : dom.window[key];
}
globalThis.getComputedStyle = dom.window.getComputedStyle;
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
const router = await import("react-router-dom");
const dialog = await import("@radix-ui/react-dialog");
after(() => dom.window.close());
const FEATURED_IDS = Array.from({ length: 10 }, (_, index) => `featured-${index}`);

test("private visitor menu, price and profile reads carry only same-origin owner cookies", async () => {
  const calls = [];
  const { api: publicMenu, profiles } = modules(
    async (url, options) => {
      calls.push({ url, options });
      const data = url.endsWith("/settings/showcase")
        ? { showPublicPrices: true }
        : url.endsWith("/settings/shop")
          ? { name: "Private Demo Cafe" }
          : [];
      return { ok: true, json: async () => ({ success: true, data }) };
    },
    { VITE_DEMO_WORKSPACE_ID: "a".repeat(32) },
  );
  const shop = publicMenu.PUBLIC_SHOPS[0],
    signal = new AbortController().signal;
  await publicMenu.loadPublicMenu(shop, signal);
  await publicMenu.loadPublicPriceVisibility(shop, signal);
  await profiles.loadPublicShop(shop, signal);
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.options.credentials, "same-origin");
    assert.equal(call.options.headers, undefined);
  }
  assert.equal(
    publicMenu.publicRequestCredentials({ apiUrl: "https://other.example.test" }),
    "omit",
  );
});

function modules(fetchImpl, env = {}, hostname = "menu.test", browser = {}) {
  const cache = new Map();
  function load(relative) {
    if (cache.has(relative)) return cache.get(relative);
    const exports = {};
    cache.set(relative, exports);
    const source = readFileSync(new URL(`../src/${relative}`, import.meta.url), "utf8").replaceAll(
      "import.meta.env",
      "__env",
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
      __env: env,
      document,
      AbortController,
      URL,
      console,
      window: {
        location: { hostname, hash: "" },
        scrollTo() {},
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        addEventListener: window.addEventListener.bind(window),
        removeEventListener: window.removeEventListener.bind(window),
        setInterval: window.setInterval.bind(window),
        clearInterval: window.clearInterval.bind(window),
        getComputedStyle: window.getComputedStyle.bind(window),
        localStorage: window.localStorage,
        ...browser,
      },
      fetch: fetchImpl,
      require(name) {
        if (name.endsWith("/config/runtime"))
          return {
            deployment: {
              id: "ui-test",
              workspaceId: env.VITE_DEMO_WORKSPACE_ID || "",
              hostedDemo: env.VITE_DEMO_HOSTED === "true",
              apiUrl: "https://api.example.test",
              socketUrl: "https://api.example.test",
              publicUrl: "https://shop.example.test",
              publicIndexing: true,
              catalogue: [
                { id: "north", label: "North", apiUrl: "https://api.example.test" },
                { id: "south", label: "South", apiUrl: "https://api2.example.test" },
              ],
              defaultShop: env.VITE_PUBLIC_DEFAULT_SHOP || "north",
            },
          };
        if (name.endsWith("/shared/BrandImage")) return load("shared/BrandImage.tsx");
        if (name.endsWith("/config/product")) return load("config/product.ts");
        if (name.endsWith("/shared/useBrandIdentity")) return load("shared/useBrandIdentity.ts");
        if (name.endsWith("/presentation")) return load("shared/presentation.ts");
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "react-router-dom") return router;
        if (name === "@radix-ui/react-dialog") return dialog;
        if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
        if (name.endsWith("/legacyBoxFee")) return load("shared/legacyBoxFee.ts");
        if (name.endsWith("/api/client")) return { API_BASE_URL: "https://local-api.test" };
        if (name.endsWith("/LanguageContext"))
          return { useLanguage: () => ({ language: "EN", setLanguage() {} }) };
        if (name.endsWith("/customerTypes")) return load("features/customer/customerTypes.ts");
        if (name.endsWith("/publicMenu")) return load("features/customer/publicMenu.ts");
        if (name.endsWith("/usePublicShop")) return load("features/customer/usePublicShop.ts");
        if (name.endsWith("/shared/shopProfile")) return load("shared/shopProfile.ts");
        if (name.endsWith("/publicMetadata")) return load("features/customer/publicMetadata.ts");
        if (name.endsWith("/PublicMenuLanguagePicker"))
          return load("features/customer/components/PublicMenuLanguagePicker.tsx");
        if (name.endsWith("/PublicLegalLinks"))
          return load("features/customer/components/PublicLegalLinks.tsx");
        if (name.endsWith("/ShopLocator"))
          return load("features/customer/components/ShopLocator.tsx");
        if (name.endsWith("/ContactIcon"))
          return load("features/customer/components/ContactIcon.tsx");
        if (name.endsWith("/utils/format")) return load("utils/format.ts");
        if (name.endsWith("/showcase")) return load("features/customer/showcase.ts");
        if (name.endsWith("/useShowcaseCarousel"))
          return load("features/customer/useShowcaseCarousel.ts");
        if (name.endsWith("/usePublicPrices")) return load("features/customer/usePublicPrices.ts");
        if (name.endsWith("/showcaseCopy")) return load("features/customer/showcaseCopy.ts");
        if (name.endsWith(".css")) return {};
        throw Error(`Unexpected import: ${name}`);
      },
    });
    return exports;
  }
  return {
    api: load("features/customer/publicMenu.ts"),
    page: () => load("features/customer/pages/PublicMenuPage.tsx").PublicMenuPage,
    home: () => load("features/customer/pages/RestaurantHomePage.tsx").RestaurantHomePage,
    legal: () => load("features/customer/pages/PublicLegalPage.tsx").PublicLegalPage,
    featured: load("features/customer/showcase.ts"),
    profiles: load("features/customer/usePublicShop.ts"),
  };
}

const menu = (shop) => ({
  categories: [
    { id: "food", nameEn: "Food" },
    { id: "drinks", nameEn: "Drinks" },
  ],
  items: [
    {
      id: "rice",
      categoryId: "food",
      nameEn: `${shop} Rice`,
      descriptionEn: "A rice dish",
      price: 60,
      imageUrl: "/uploads/rice.jpg",
      isAvailable: true,
    },
    {
      id: "tea",
      categoryId: "drinks",
      nameEn: `${shop} Tea`,
      descriptionEn: "A cup of tea",
      price: 25,
      isAvailable: false,
    },
  ],
  dailySpecialIds: [],
});
const response = (data) => ({
  ok: true,
  json: async () => ({
    success: true,
    data: data.items.map((item) => ({
      ...item,
      category: data.categories.find((entry) => entry.id === item.categoryId),
    })),
  }),
});

test("search files advertise the public pages and exclude unfinished policies and ordering URLs", () => {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../src/config/siteDocuments.ts", import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText,
    { exports },
  );
  const documents = exports.siteDocuments("https://shop.example.test", true, ["north", "south"]);
  const robots = documents["robots.txt"],
    sitemap = documents["sitemap.xml"];
  const xml = new JSDOM(sitemap, { contentType: "application/xml" });
  try {
    assert.deepEqual(
      [...xml.window.document.querySelectorAll("loc")].map((node) => node.textContent),
      [
        "https://shop.example.test/",
        "https://shop.example.test/menu?shop=north",
        "https://shop.example.test/menu?shop=south",
      ],
    );
    assert.doesNotMatch(sitemap, /privacy-policy|terms-of-use|waiter|delivery|admin|customer/);
    assert.match(robots, /Sitemap: https:\/\/shop\.example\.test\/sitemap\.xml/);
    assert.match(robots, /Disallow: \/waiter/);
    assert.match(robots, /Disallow: \/admin/);
    assert.doesNotMatch(robots, /Disallow: \/(?:\r?\n|menu)/);
  } finally {
    xml.window.close();
  }
});

test("shop API requests omit credentials and resolve photos against the selected shop", async () => {
  const calls = [];
  const { api } = modules(async (url, options) => {
    calls.push({ url, options });
    return response(menu("North"));
  });
  const shop = api.getPublicShop("south");
  await api.loadPublicMenu(shop, new AbortController().signal);
  assert.equal(calls[0].url, "https://api2.example.test/api/v1/menu");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.headers, undefined);
  assert.equal(calls[0].options.method, undefined); // fetch defaults to GET
  assert.equal(
    api.publicMenuImageUrl("/uploads/rice.jpg", shop),
    "https://api2.example.test/uploads/rice.jpg",
  );
  assert.equal(api.publicMenuImageUrl("javascript:alert(1)", shop), undefined);
  assert.equal(shop.phone, "");
  assert.equal(shop.mapUrl, "");
  const south = modules(
    async () => response(menu("CM")),
    { VITE_PUBLIC_DEFAULT_SHOP: "south" },
    "south.example.test",
  ).api;
  assert.equal(south.getPublicShop(null).id, "south");
  assert.equal(south.getPublicShop("north").phone, "");
  assert.equal(south.getPublicShop("north").label, "North");
  assert.equal(
    modules(() => {}, { VITE_PUBLIC_MENU_PREVIEW: "false" }).api.PUBLIC_MENU_ENABLED,
    false,
  );
});

test("failed or malformed shop responses are rejected instead of showing another shop’s menu", async () => {
  for (const result of [
    { ok: false },
    { ok: true, json: async () => ({ success: true, data: { items: [] } }) },
  ]) {
    const { api } = modules(async () => result);
    await assert.rejects(
      api.loadPublicMenu(api.getPublicShop("north"), new AbortController().signal),
    );
  }
});

const flush = (action = () => {}) =>
  React.act(async () => {
    await action();
  });
const button = (label) =>
  [...document.querySelectorAll("button")].find((entry) => entry.textContent.trim() === label);
async function mount(
  fetchImpl,
  url = "/menu?shop=north",
  home = false,
  browser = {},
  prices = true,
  presentation = {},
) {
  const mod = modules(
    (url, options) => {
      if (url.endsWith("/settings/shop"))
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            data: {
              name: url.includes("api2.") ? "South Tea" : "Maple Cafe",
              address: url.includes("api2.") ? "South Demo Street" : "North Demo Street",
              phone: url.includes("api2.") ? "0000000002" : "0000000001",
              email: "hello@example.test",
              facebookLink: url.includes("api2.")
                ? "https://social.example.test/demo-social-south"
                : "https://social.example.test/demo-social-north",
              mapLink: url.includes("api2.")
                ? "https://maps.example.test/demo-map-south"
                : "https://maps.example.test/demo-map-north",
              lineId: url.includes("api2.") ? null : "@demo_shop_a",
              logoUrl: "/uploads/images/demo-logo.png",
              ...presentation,
            },
          }),
        });
      if (url.endsWith("/settings/showcase")) {
        return typeof prices === "function"
          ? prices(url, options)
          : Promise.resolve({
              ok: true,
              json: async () => ({ success: true, data: { showPublicPrices: prices } }),
            });
      }
      return fetchImpl(url, options);
    },
    {},
    "menu.test",
    browser,
  );
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await flush(() =>
    root.render(
      React.createElement(
        router.MemoryRouter,
        { initialEntries: [url] },
        React.createElement(
          router.Routes,
          null,
          React.createElement(router.Route, {
            path: "/",
            element: React.createElement(mod.home()),
          }),
          React.createElement(router.Route, {
            path: "/menu",
            element: React.createElement(mod.page()),
          }),
          React.createElement(router.Route, {
            path: "/privacy-policy",
            element: React.createElement(mod.legal(), { kind: "privacy" }),
          }),
          React.createElement(router.Route, {
            path: "/terms-of-use",
            element: React.createElement(mod.legal(), { kind: "terms" }),
          }),
        ),
      ),
    ),
  );
  return {
    element,
    close: async () => {
      await flush(() => root.unmount());
      element.remove();
    },
  };
}

test("visitors browse categories, search and dish details without changing cart or order storage", async () => {
  localStorageSnapshot();
  const before = JSON.stringify({ ...window.localStorage });
  const view = await mount(async () => response(menu("North")));
  try {
    assert.equal(document.querySelectorAll(".public-menu-card").length, 2);
    assert.match(view.element.textContent, /฿60/);
    await flush(() => button("Drinks").click());
    assert.equal(document.querySelectorAll(".public-menu-card").length, 1);
    assert.match(document.querySelector(".public-menu-card").textContent, /North Tea/);
    await flush(() => button("All dishes").click());
    const search = document.querySelector('input[type="search"]');
    await flush(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
        search,
        "Rice",
      );
      search.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    assert.equal(document.querySelectorAll(".public-menu-card").length, 1);
    await flush(() => document.querySelector(".public-menu-card").click());
    assert.match(document.querySelector('[role="dialog"]').textContent, /North Rice/);
    assert.match(document.querySelector('[role="dialog"]').textContent, /฿60/);
    await flush(() => document.querySelector('[aria-label="Close details"]').click());
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(document.querySelector(".public-menu-order"), null);
    assert.equal(document.querySelector('a[href*="/waiter"], a[href*="/delivery"]'), null);
    assert.equal(JSON.stringify({ ...window.localStorage }), before);
    assert.equal(view.element.textContent.includes("Add to cart"), false);
  } finally {
    await view.close();
  }
});

function localStorageSnapshot() {
  window.localStorage.setItem("customer_draft_test", '{"tableId":"table-6","quantity":2}');
  window.localStorage.setItem("pos_auth_token", "private-staff-token");
}

test("policy routes are real reviewable drafts with contacts and noindex metadata", async () => {
  for (const [path, heading] of [
    ["/privacy-policy", "Privacy Policy"],
    ["/terms-of-use", "Terms of Use"],
  ]) {
    let reads = 0;
    const view = await mount(() => {
      reads++;
      throw Error("Policies must not fetch ordering data");
    }, path);
    try {
      assert.equal(document.querySelector("h1").textContent, heading);
      assert.match(
        document.querySelector('[role="note"]').textContent,
        /Draft — not yet effective/,
      );
      assert.match(view.element.textContent, /North/);
      assert.match(view.element.textContent, /South/);
      assert.equal(document.head.querySelector('meta[name="robots"]').content, "noindex, follow");
      assert.equal(
        document.head.querySelector('link[rel="canonical"]').href,
        `https://shop.example.test${path}`,
      );
      assert.match(document.title, /Draft/);
      assert.ok(document.querySelector('a[href="tel:0000000001"]'));
      assert.ok(document.querySelector('a[href="tel:0000000002"]'));
      assert.equal(reads, 0);
      assert.equal(document.querySelector("form, textarea"), null);
    } finally {
      await view.close();
    }
    assert.equal(document.head.querySelector('meta[name="robots"]'), null);
  }
});

test("home schema and canonical metadata are replaced by noindex on policy navigation and restored on return", async () => {
  const view = await mount(async () => response(menu("North")), "/", true);
  try {
    const schema = document.head.querySelector('script[type="application/ld+json"]');
    assert.equal(JSON.parse(schema.textContent).name, "Maple Cafe");
    assert.equal(JSON.parse(schema.textContent)["@type"], "WebSite");
    assert.equal(
      document.head.querySelector('link[rel="canonical"]').href,
      "https://shop.example.test/",
    );
    assert.equal(document.head.querySelector('meta[name="robots"]').content, "index, follow");
    assert.ok(document.querySelector(".home-footer-shops .home-footer-shop"));
    assert.equal(document.querySelectorAll(".home-footer-shops > .home-footer-shop").length, 2);
    assert.match(
      document.querySelector(".home-footer-support").textContent,
      /Website support.*hello@example.test/,
    );
    await flush(() =>
      document
        .querySelector('.home-footer-bottom a[href="/privacy-policy"]')
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true })),
    );
    assert.equal(document.querySelector("h1").textContent, "Privacy Policy");
    assert.equal(document.head.querySelector('script[type="application/ld+json"]'), null);
    assert.equal(document.head.querySelector('meta[name="robots"]').content, "noindex, follow");
    await flush(() =>
      document
        .querySelector(".public-legal-home")
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true })),
    );
    assert.ok(document.querySelector(".home-hero"));
    assert.equal(document.head.querySelector('meta[name="robots"]').content, "index, follow");
    assert.equal(document.head.querySelectorAll('link[rel="canonical"]').length, 1);
    assert.equal(document.head.querySelectorAll('script[type="application/ld+json"]').length, 1);
  } finally {
    await view.close();
  }
});

test("dish deep links canonicalize to their own shop menu and leave no duplicate head metadata", async () => {
  const view = await mount(async () => response(menu("South")), "/menu?shop=south&dish=rice");
  try {
    assert.equal(
      document.head.querySelector('link[rel="canonical"]').href,
      "https://shop.example.test/menu?shop=south",
    );
    assert.equal(
      document.head.querySelector('meta[property="og:url"]').content,
      "https://shop.example.test/menu?shop=south",
    );
    assert.match(document.head.querySelector('meta[name="description"]').content, /South/);
    assert.equal(document.head.querySelectorAll('meta[name="description"]').length, 1);
    assert.equal(document.head.querySelectorAll('meta[property="og:title"]').length, 1);
  } finally {
    await view.close();
  }
});

const pagedMenu = (shop = "North", count = 26) => {
  const data = menu(shop);
  const template = data.items[0];
  data.items = Array.from({ length: count }, (_, index) => ({
    ...template,
    id: `dish-${index + 1}`,
    nameEn: `${shop} dish ${String(index + 1).padStart(2, "0")}`,
    categoryId: index < 18 ? "food" : "drinks",
    isAvailable: index % 2 === 0,
    hasStockTracking: true,
    stock: 0,
  }));
  return data;
};

const cardNames = () =>
  [...document.querySelectorAll(".public-menu-card h2")].map((entry) => entry.textContent);
const nextPage = () => document.querySelector('[aria-label="Next menu page"]');
const previousPage = () => document.querySelector('[aria-label="Previous menu page"]');
async function searchFor(query) {
  const search = document.querySelector('input[type="search"]');
  await flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
      search,
      query,
    );
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

test("menu pagination shows twelve dishes, supports numbered pages and boundaries, and keeps details working", async () => {
  let reads = 0;
  const view = await mount(async () => {
    reads++;
    return response(pagedMenu());
  });
  try {
    assert.equal(cardNames().length, 12);
    assert.equal(cardNames()[0], "North dish 01");
    assert.equal(previousPage().disabled, true);
    assert.match(
      document.querySelector(".public-menu-count").textContent,
      /Showing 1–12 of 26 dishes/,
    );
    const results = document.querySelector(".public-menu-results");
    const scrolls = [];
    results.scrollIntoView = (options) => scrolls.push(options);
    await flush(() => nextPage().click());
    assert.equal(cardNames().length, 12);
    assert.equal(cardNames()[0], "North dish 13");
    assert.equal(
      document.querySelector('.public-menu-pagination [aria-current="page"]').textContent,
      "2",
    );
    assert.equal(document.activeElement, results);
    assert.equal(scrolls[0].block, "start");
    await flush(() => document.querySelector(".public-menu-card").click());
    assert.match(document.querySelector('[role="dialog"]').textContent, /North dish 13/);
    await flush(() => document.querySelector('[aria-label="Close details"]').click());
    await flush(() => nextPage().click());
    assert.deepEqual(cardNames(), ["North dish 25", "North dish 26"]);
    assert.equal(nextPage().disabled, true);
    assert.match(
      document.querySelector(".public-menu-count").textContent,
      /Showing 25–26 of 26 dishes/,
    );
    await flush(() => nextPage().click());
    assert.equal(cardNames().length, 2);
    await flush(() => previousPage().click());
    assert.equal(cardNames()[0], "North dish 13");
    await flush(() => document.querySelector('[aria-label="Page 1"]').click());
    assert.equal(cardNames()[0], "North dish 01");
    assert.equal(reads, 1);
    assert.doesNotMatch(view.element.textContent, /Currently unavailable|Available|Out of stock/);
  } finally {
    await view.close();
  }
});

test("search, category changes and a different shop reset menu pagination", async () => {
  const view = await mount(async (url) =>
    response(pagedMenu(url.startsWith("https://api2.example.test/") ? "South" : "North")),
  );
  try {
    await flush(() => document.querySelector('[aria-label="Page 3"]').click());
    await searchFor("dish 02");
    assert.deepEqual(cardNames(), ["North dish 02"]);
    assert.equal(document.querySelector(".public-menu-pagination"), null);
    await searchFor("");
    assert.equal(cardNames()[0], "North dish 01");
    await flush(() => nextPage().click());
    await flush(() => button("Food").click());
    assert.equal(cardNames()[0], "North dish 01");
    assert.match(
      document.querySelector(".public-menu-count").textContent,
      /Showing 1–12 of 18 dishes/,
    );
    await flush(() => nextPage().click());
    assert.equal(cardNames().length, 6);
    await flush(() => button("Drinks").click());
    assert.equal(cardNames()[0], "North dish 19");
    assert.equal(cardNames().length, 8);
    assert.equal(document.querySelector(".public-menu-pagination"), null);
    await flush(() => button("All dishes").click());
    await flush(() => document.querySelector('[aria-label="Page 3"]').click());
    await searchFor("No such dish");
    assert.equal(cardNames().length, 0);
    await flush(() => button("Clear filters").click());
    assert.equal(cardNames()[0], "North dish 01");
    await flush(() => nextPage().click());
    await flush(() => {
      const select = document.querySelector("select");
      select.value = "south";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(cardNames()[0], "South dish 01");
    assert.equal(previousPage().disabled, true);
    assert.equal(document.title, "South Tea | South Menu");
  } finally {
    await view.close();
  }
});

test("featured dish deep links select their menu page and never show operational status", async () => {
  const view = await mount(async () => response(pagedMenu()), "/menu?shop=north&dish=dish-25");
  try {
    const details = document.querySelector('[role="dialog"]');
    assert.match(details.textContent, /North dish 25/);
    assert.doesNotMatch(details.textContent, /Available|unavailable|Out of stock/);
    await flush(() => document.querySelector('[aria-label="Close details"]').click());
    assert.equal(cardNames()[0], "North dish 25");
    assert.equal(
      document.querySelector('.public-menu-pagination [aria-current="page"]').textContent,
      "3",
    );
    assert.doesNotMatch(document.body.textContent, /Available|unavailable|Out of stock/);
  } finally {
    await view.close();
  }
});

test("empty and single-page menus have no redundant pagination controls", async () => {
  for (const count of [0, 1, 12]) {
    const view = await mount(async () => response(pagedMenu("North", count)));
    try {
      assert.equal(cardNames().length, count);
      assert.equal(document.querySelector(".public-menu-pagination"), null);
      if (count === 0) assert.match(view.element.textContent, /No dishes to show/);
    } finally {
      await view.close();
    }
  }
});

test("public price reads omit staff credentials, reject malformed preferences, and use the requested shop", async () => {
  const calls = [];
  const { api } = modules(async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ success: true, data: { showPublicPrices: false } }) };
  });
  assert.equal(
    await api.loadPublicPriceVisibility(api.getPublicShop("south"), new AbortController().signal),
    false,
  );
  assert.equal(calls[0].url, "https://api2.example.test/api/v1/settings/showcase");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.cache, "no-store");
  assert.equal(calls[0].options.headers, undefined);
  for (const result of [
    { ok: false },
    { ok: true, json: async () => ({ success: true, data: { showPublicPrices: "false" } }) },
  ]) {
    const invalid = modules(async () => result).api;
    await assert.rejects(
      invalid.loadPublicPriceVisibility(
        invalid.getPublicShop("north"),
        new AbortController().signal,
      ),
    );
  }
});

test("turning public prices off hides labels in menu cards, direct dish details, and the showcase", async () => {
  const catalogue = await mount(
    async () => response(menu("North")),
    "/menu?shop=north&dish=rice",
    false,
    {},
    false,
  );
  try {
    assert.equal(document.querySelectorAll(".public-menu-card").length, 2);
    assert.ok(document.querySelector('[role="dialog"]'));
    assert.doesNotMatch(document.body.textContent, /฿|Menu prices shown/);
    assert.match(document.querySelector('[role="dialog"]').textContent, /North Rice/);
  } finally {
    await catalogue.close();
  }
  const data = menu("North");
  data.items[0].id = FEATURED_IDS[0];
  const home = await mount(async () => response(data), "/", true, {}, false);
  try {
    assert.equal(document.querySelectorAll(".home-dish").length, 2);
    assert.doesNotMatch(home.element.textContent, /฿|Current North menu prices/);
  } finally {
    await home.close();
  }
});

test("settings failures keep the menu usable with prices hidden; focus refreshes saved visibility", async () => {
  let preference;
  const view = await mount(
    async () => response(menu("North")),
    "/menu?shop=north",
    false,
    {},
    async () => {
      if (preference === undefined) throw Error("offline");
      return {
        ok: true,
        json: async () => ({ success: true, data: { showPublicPrices: preference } }),
      };
    },
  );
  try {
    assert.match(view.element.textContent, /North Rice/);
    assert.doesNotMatch(view.element.textContent, /฿/);
    preference = true;
    await flush(() => window.dispatchEvent(new window.Event("focus")));
    assert.match(view.element.textContent, /฿60/);
    preference = false;
    await flush(() => window.dispatchEvent(new window.Event("focus")));
    assert.doesNotMatch(view.element.textContent, /฿/);
  } finally {
    await view.close();
  }
});

test("shop switches cannot display prices from a late response belonging to another shop", async () => {
  const requests = [];
  const view = await mount(
    async (url) => response(menu(url.startsWith("https://api2.example.test/") ? "CM" : "North")),
    "/menu?shop=north",
    false,
    {},
    (url, options) => new Promise((resolve) => requests.push({ url, options, resolve })),
  );
  try {
    await flush(() => {
      const select = document.querySelector("select");
      select.value = "south";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(requests[0].options.signal.aborted, true);
    const settings = (showPublicPrices) => ({
      ok: true,
      json: async () => ({ success: true, data: { showPublicPrices } }),
    });
    await flush(() => requests[1].resolve(settings(false)));
    await flush(() => requests[0].resolve(settings(true)));
    assert.match(view.element.textContent, /CM Rice/);
    assert.doesNotMatch(view.element.textContent, /฿/);
  } finally {
    await view.close();
  }
});

test("the default public menu uses English without borrowing other languages", async () => {
  const data = menu("North");
  data.items[0].nameEn = "";
  data.items[0].nameMy = "ထမင်း";
  data.items[0].descriptionEn = "";
  data.items[0].descriptionMy = "မြန်မာအစားအစာ";
  data.categories[0].nameEn = "";
  data.categories[0].nameTh = "อาหาร";
  const view = await mount(async () => response(data));
  try {
    assert.match(view.element.textContent, /Other dishes/);
    assert.match(view.element.textContent, /Dish/);
    assert.doesNotMatch(
      [".public-menu-categories", ".public-menu-results"]
        .map((selector) => view.element.querySelector(selector).textContent.replaceAll("฿", ""))
        .join(" "),
      /[\u1000-\u109f\u0e00-\u0e7f]/,
    );
    assert.equal(document.querySelector(".public-menu-page").lang, "en");
    assert.equal(document.querySelector(".home-menu-language select").value, "en");
  } finally {
    await view.close();
  }
});

test("featured dishes and both public menus share the visitor's chosen menu language", async () => {
  const storageKey = "pos-platform.public-menu-language";
  window.localStorage.removeItem(storageKey);
  const featuredId = FEATURED_IDS[0];
  const view = await mount(
    async (url) => {
      const south = url.startsWith("https://api2.example.test/");
      const data = menu(south ? "South" : "North");
      if (!south) data.items[0].id = featuredId;
      data.items[0].nameMy = "ထမင်း";
      data.items[0].descriptionMy = "မြန်မာအစားအစာ";
      data.items[0].nameTh = south ? "ข้าวเชียงใหม่" : "ข้าวเชียงราย";
      data.categories[0].nameMy = "အစားအစာ";
      data.categories[0].nameTh = "อาหาร";
      return response(data);
    },
    "/",
    true,
  );
  const select = (selector, value) =>
    flush(() => {
      const control = document.querySelector(selector);
      control.value = value;
      control.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
  try {
    assert.equal(document.querySelector(".home-dish h3").textContent, "North Rice");
    await select(".home-menu-language select", "my");
    const featured = document.querySelector(".home-dish");
    assert.equal(featured.querySelector("h3").textContent, "ထမင်း");
    assert.equal(featured.querySelector("h3").lang, "my");
    await flush(() => featured.click());
    assert.equal(document.querySelector(".home-menu-language select").value, "my");
    assert.match(document.querySelector('[role="dialog"]').textContent, /မြန်မာအစားအစာ/);
    await flush(() => document.querySelector('[aria-label="Close details"]').click());
    assert.ok(button("အစားအစာ"));
    await searchFor("ထမင်း");
    assert.deepEqual(cardNames(), ["ထမင်း"]);
    await searchFor("");

    await select(".home-menu-language select", "th");
    assert.deepEqual(cardNames(), ["ข้าวเชียงราย", "North Tea"]);
    assert.equal(document.querySelector(".public-menu-card h2").lang, "th");
    await select(".public-menu-shop select", "south");
    assert.equal(document.querySelector(".home-menu-language select").value, "th");
    assert.deepEqual(cardNames(), ["ข้าวเชียงใหม่", "South Tea"]);
    assert.ok(button("อาหาร"));
    assert.equal(window.localStorage.getItem(storageKey), "th");
  } finally {
    await view.close();
    window.localStorage.removeItem(storageKey);
  }
});

test("footer navigation points to real sections and the menu returns home at the top", async () => {
  const scrolls = [];
  const view = await mount(async () => response(menu("North")), "/", true, {
    scrollTo: (options) => scrolls.push(options),
  });
  try {
    const explore = document.querySelector(".home-footer-explore");
    const links = [...explore.querySelectorAll("a")];
    assert.deepEqual(
      links.map((a) => a.textContent),
      ["Home", "Our menu", "Featured dishes", "Our shop locations"],
    );
    for (const a of links.filter((a) => a.hash)) assert.ok(document.querySelector(a.hash), a.hash);
    assert.equal(links[0].hash, "#top");
    await flush(() =>
      links[1].dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true })),
    );
    assert.ok(document.querySelector(".public-menu-page"));
    await flush(() =>
      document
        .querySelector(".public-menu-home")
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true })),
    );
    assert.ok(document.querySelector("#top .home-hero"));
    assert.equal(scrolls.at(-1).top, 0);
  } finally {
    await view.close();
  }
});

test("switching shops clears the old menu and ignores a late response", async () => {
  const calls = [];
  const view = await mount(
    (url, options) => new Promise((resolve) => calls.push({ url, options, resolve })),
  );
  try {
    await flush(() => {
      const select = document.querySelector("select");
      select.value = "south";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].options.signal.aborted, true);
    assert.equal(document.querySelector("select").value, "south");
    await flush(() => calls[1].resolve(response(menu("CM"))));
    assert.match(view.element.textContent, /CM Rice/);
    await flush(() => calls[0].resolve(response(menu("North"))));
    assert.doesNotMatch(view.element.textContent, /North Rice/);
    assert.match(view.element.textContent, /CM Rice/);
  } finally {
    await view.close();
  }
});

test("an unavailable menu offers retry and recovers without starting an order", async () => {
  let calls = 0;
  const view = await mount(async () => {
    if (++calls === 1) throw Error("offline");
    return response(menu("North"));
  });
  try {
    assert.match(document.querySelector('[role="alert"]').textContent, /unavailable/);
    await flush(() => button("Try again").click());
    assert.equal(calls, 2);
    assert.match(view.element.textContent, /North Rice/);
    assert.equal(document.querySelector('[role="alert"]'), null);
  } finally {
    await view.close();
  }
});

test("featured dish links open the correct browse-only details directly", async () => {
  const view = await mount(async () => response(menu("North")), "/menu?shop=north&dish=tea");
  try {
    const details = document.querySelector('[role="dialog"]');
    assert.match(details.textContent, /North Tea/);
    assert.match(details.textContent, /฿25/);
    assert.equal(
      document.querySelector('a[href*="/waiter"], a[href*="/delivery"], a[href*="checkout"]'),
      null,
    );
    await flush(() => document.querySelector('[aria-label="Close details"]').click());
    assert.equal(document.querySelector('[role="dialog"]'), null);
  } finally {
    await view.close();
  }
});

test("the homepage shows the first ten active catalogue items in catalogue order", async () => {
  const { featured } = modules(() => {});
  const ids = FEATURED_IDS;
  const data = menu("North");
  data.items = ids.map((id, index) => ({
    ...data.items[0],
    id,
    nameEn: `Featured dish ${index + 1}`,
    price: 20 + index,
  }));
  data.items.push({ ...data.items[0], id: "excluded-pork", nameEn: "Wat Thway Dote Htoe" });

  const view = await mount(async () => response(data), "/", true);
  try {
    const cards = [...document.querySelectorAll(".home-dish")];
    assert.equal(cards.length, 10);
    cards.forEach((card, index) => {
      assert.equal(card.getAttribute("href"), `/menu?shop=north&dish=${ids[index]}`);
      assert.equal(card.querySelector("h3").textContent, `Featured dish ${index + 1}`);
      assert.match(card.textContent, new RegExp(`฿${20 + index}`));
    });
    assert.doesNotMatch(view.element.textContent, /Wat Thway Dote Htoe/);
    assert.equal(
      document.querySelector('a[href*="/waiter"], a[href*="/delivery"], a[href*="checkout"]'),
      null,
    );
    assert.equal(document.querySelectorAll(".home-locator-entry").length, 2);
    assert.equal(document.querySelectorAll(".home-shop-map").length, 1);
    assert.equal(document.querySelectorAll(".home-carousel-controls").length, 0);
    const track = document.querySelector(".home-dish-carousel");
    Object.defineProperties(track, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 2400 },
      scrollLeft: { value: 0, writable: true },
    });
    const moves = [];
    track.scrollBy = (options) => {
      moves.push(options);
      track.scrollLeft += options.left;
      track.dispatchEvent(new window.Event("scroll"));
    };
    await flush(() => window.dispatchEvent(new window.Event("resize")));
    await flush(() =>
      track.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      ),
    );
    assert.equal(moves[0].left, 510);
  } finally {
    await view.close();
  }
});

test("carousel glides at a steady speed and reverses at the end; pauses for hover, focus, hidden tabs, and explicit pause", async () => {
  const previousHidden = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { value: false, writable: true, configurable: true });
  const callbacks = new Map();
  let nextId = 0;
  const browser = {
    requestAnimationFrame(callback) {
      callbacks.set(++nextId, callback);
      return nextId;
    },
    cancelAnimationFrame(id) {
      callbacks.delete(id);
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  const data = menu("North");
  const ids = FEATURED_IDS;
  data.items = ids.map((id) => ({ ...data.items[0], id }));
  const view = await mount(async () => response(data), "/", true, browser);
  try {
    const track = document.querySelector(".home-dish-carousel");
    Object.defineProperties(track, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 2400 },
      scrollLeft: { value: 0, writable: true },
    });
    let time = 1000;
    const frame = async () => {
      const [id, callback] = callbacks.entries().next().value;
      callbacks.delete(id);
      await flush(() => callback((time += 50)));
    };
    assert.equal(callbacks.size, 1);
    await frame(); // First frame establishes the clock.
    await frame();
    assert.ok(Math.abs(track.scrollLeft - 1.4) < 0.01);
    await frame();
    assert.ok(Math.abs(track.scrollLeft - 2.8) < 0.01);
    track.scrollLeft = 1800;
    await frame();
    assert.ok(track.scrollLeft < 1800 && track.scrollLeft > 1798);

    await flush(() => track.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true })));
    assert.equal(callbacks.size, 0);
    await flush(() =>
      track.dispatchEvent(
        new window.MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }),
      ),
    );
    assert.equal(callbacks.size, 1);
    await flush(() => track.querySelector("a").focus());
    assert.equal(callbacks.size, 0);
    await flush(() => track.querySelector("a").blur());
    assert.equal(callbacks.size, 1);

    await flush(() => document.querySelector('[aria-label="Pause slideshow"]').click());
    assert.equal(callbacks.size, 0);
    await flush(() => document.querySelector('[aria-label="Play slideshow"]').click());
    assert.equal(callbacks.size, 1);
    await flush(() => {
      document.hidden = true;
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    assert.equal(callbacks.size, 0);
    await flush(() => {
      document.hidden = false;
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    assert.equal(callbacks.size, 1);
  } finally {
    await view.close();
    assert.equal(callbacks.size, 0);
    if (previousHidden) Object.defineProperty(document, "hidden", previousHidden);
    else delete document.hidden;
  }
});

test("reduced-motion preference disables automatic carousel animation", async () => {
  let animationFrames = 0;
  const ids = FEATURED_IDS;
  const data = menu("North");
  data.items = ids.map((id) => ({ ...data.items[0], id }));
  const view = await mount(async () => response(data), "/", true, {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame() {
      animationFrames++;
      return 1;
    },
    cancelAnimationFrame() {},
  });
  try {
    assert.equal(animationFrames, 0);
    assert.equal(document.querySelector('[aria-label="Pause slideshow"]'), null);
  } finally {
    await view.close();
  }
});

test("footer contacts use icon-only links and reveal details for hover, focus, and touch", async () => {
  const view = await mount(async () => response(menu("North")), "/", true);
  try {
    const footer = document.querySelector(".home-footer");
    assert.equal(footer.querySelectorAll(".home-contact-icon").length, 8);
    const facebook = footer.querySelector('.home-contact-facebook[href*="demo-social-north"]');
    assert.equal(facebook.textContent.trim(), "");
    assert.match(facebook.getAttribute("aria-label"), /North.*Facebook/);
    assert.match(facebook.querySelector("img").src, /facebook.svg$/);
    assert.equal(document.querySelector('[role="tooltip"]'), null);
    const item = facebook.closest(".home-contact-item");
    await flush(() => item.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true })));
    assert.match(document.querySelector('[role="tooltip"]').textContent, /demo-social-north/);
    await flush(() =>
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })),
    );
    assert.equal(document.querySelector('[role="tooltip"]'), null);
    await flush(() => facebook.focus());
    assert.match(document.querySelector('[role="tooltip"]').textContent, /Facebook/);
    await flush(() => facebook.blur());
    assert.equal(document.querySelector('[role="tooltip"]'), null);

    const line = footer.querySelector("a.home-contact-line");
    const touches = [];
    const preventNavigation = (event) => {
      touches.push(event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener("click", preventNavigation);
    try {
      for (let tap = 0; tap < 2; tap++) {
        await flush(() => {
          const pointer = new window.Event("pointerdown", { bubbles: true });
          Object.defineProperty(pointer, "pointerType", { value: "touch" });
          line.dispatchEvent(pointer);
          line.dispatchEvent(
            new window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
          );
        });
        assert.match(document.querySelector('[role="tooltip"]').textContent, /@demo_shop_a/);
      }
      assert.deepEqual(touches, [true, false]);
    } finally {
      document.removeEventListener("click", preventNavigation);
    }
    await flush(() =>
      document.body.dispatchEvent(new window.Event("pointerdown", { bubbles: true })),
    );
    assert.equal(document.querySelector('[role="tooltip"]'), null);
    const unavailable = footer.querySelector("button.home-contact-line");
    assert.equal(unavailable.getAttribute("aria-disabled"), "true");
    await flush(() => unavailable.click());
    assert.match(document.querySelector('[role="tooltip"]').textContent, /Coming soon/);
    assert.equal(unavailable.hasAttribute("href"), false);
  } finally {
    await view.close();
  }
});

test("the locator switches the large map between shops without entering an ordering flow", async () => {
  const view = await mount(async () => response(menu("North")), "/", true);
  try {
    const locator = document.querySelector(".home-locator");
    const rows = [...locator.querySelectorAll(".home-location-select")];
    assert.equal(rows.length, 2);
    assert.equal(rows[0].getAttribute("aria-pressed"), "true");
    assert.match(locator.querySelector("iframe").src, /North%20Demo%20Street/);
    await flush(() => rows[1].click());
    assert.equal(rows[1].getAttribute("aria-pressed"), "true");
    assert.equal(rows[0].getAttribute("aria-pressed"), "false");
    assert.equal(locator.querySelectorAll("iframe").length, 1);
    assert.match(locator.querySelector("iframe").title, /South/);
    assert.match(locator.querySelector("iframe").src, /South%20Demo%20Street/);
    assert.equal(
      locator.querySelector(".home-locator-map-caption a").getAttribute("href"),
      "https://maps.example.test/demo-map-south",
    );
    assert.equal(
      locator.querySelector('a[href*="/waiter"], a[href*="/delivery"], .home-button'),
      null,
    );
    await flush(() => rows[0].click());
    assert.match(locator.querySelector("iframe").title, /North/);
    assert.equal(document.querySelectorAll(".home-footer-explore").length, 1);
    assert.equal(document.querySelector(".home-footer-invitation"), null);
    assert.equal(document.querySelectorAll(".home-footer-shop").length, 2);
    assert.equal(document.querySelector('.home-footer input[type="email"]'), null);
  } finally {
    await view.close();
  }
});

test("dragging the button-free carousel scrolls without accidentally opening a dish", async () => {
  const ids = FEATURED_IDS;
  const data = menu("North");
  data.items = ids.map((id) => ({ ...data.items[0], id }));
  const view = await mount(async () => response(data), "/", true);
  try {
    const track = document.querySelector(".home-dish-carousel");
    Object.defineProperty(track, "scrollLeft", { value: 100, writable: true });
    const pointer = (type, x) => {
      const event = new window.MouseEvent(type, { bubbles: true, button: 0, clientX: x });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
      track.dispatchEvent(event);
    };
    await flush(() => {
      pointer("pointerdown", 300);
      pointer("pointermove", 80);
    });
    assert.equal(track.scrollLeft, 320);
    assert.equal(track.dataset.dragging, "true");
    await flush(() => pointer("pointerup", 80));
    assert.equal(track.dataset.dragging, undefined);
    const click = new window.MouseEvent("click", { bubbles: true, cancelable: true });
    await flush(() => track.querySelector("a").dispatchEvent(click));
    assert.equal(click.defaultPrevented, true);
    assert.equal(document.querySelector(".home-carousel-controls"), null);
    assert.equal(document.querySelectorAll(".home-section-top button").length, 0);
  } finally {
    await view.close();
  }
});

test("public branding loads from the selected deployment without staff credentials or private fields", async () => {
  const calls = [];
  const { api, profiles } = modules(async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      json: async () => ({
        success: true,
        data: {
          name: "Juniper Tea",
          logoUrl: "/uploads/images/juniper.png",
          address: "20 Fictional Lane",
          phone: "0000000000",
          facebookLink: "https://social.example.test/juniper",
          websiteUrl: "javascript:alert(1)",
          taxId: "private-tax",
          wifiPassword: "private-wifi",
        },
      }),
    };
  });
  const shop = await profiles.loadPublicShop(
    api.getPublicShop("south"),
    new AbortController().signal,
  );
  assert.equal(calls[0].url, "https://api2.example.test/api/v1/settings/shop");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.headers, undefined);
  assert.equal(shop.name, "Juniper Tea");
  assert.equal(shop.logoUrl, "https://api2.example.test/uploads/images/juniper.png");
  assert.equal(shop.websiteUrl, "");
  assert.equal("taxId" in shop, false);
  assert.equal("wifiPassword" in shop, false);
  assert.ok(shop.mapEmbedUrl.includes("20%20Fictional%20Lane"));
});

test("unavailable or malformed branding is rejected and external logos are not embedded", async () => {
  for (const response of [
    { ok: false },
    { ok: true, json: async () => ({ success: true, data: {} }) },
  ]) {
    const { api, profiles } = modules(async () => response);
    await assert.rejects(
      profiles.loadPublicShop(api.getPublicShop(null), new AbortController().signal),
    );
  }
  const { api, profiles } = modules(async () => ({
    ok: true,
    json: async () => ({
      success: true,
      data: { name: "Tea Shop", logoUrl: "https://remote.example.test/logo.png" },
    }),
  }));
  const shop = await profiles.loadPublicShop(api.getPublicShop(null), new AbortController().signal);
  assert.equal(shop.logoUrl, null);
  assert.equal(shop.mapEmbedUrl, "");
  assert.equal(shop.phone, "");
});

test("hosted demo menu, profile and price reads retain only the matching access cookie", async () => {
  const calls = [];
  const { api: publicMenu, profiles } = modules(
    async (url, options) => {
      calls.push(options);
      return {
        ok: true,
        json: async () => ({
          success: true,
          data: url.endsWith("/settings/shop")
            ? { name: "Hosted Demo" }
            : url.endsWith("/settings/showcase")
              ? { showPublicPrices: true }
              : [],
        }),
      };
    },
    { VITE_DEMO_HOSTED: "true" },
  );
  const shop = publicMenu.PUBLIC_SHOPS[0],
    signal = new AbortController().signal;
  await publicMenu.loadPublicMenu(shop, signal);
  await publicMenu.loadPublicPriceVisibility(shop, signal);
  await profiles.loadPublicShop(shop, signal);
  assert.equal(calls.length, 3);
  for (const options of calls) assert.equal(options.credentials, "same-origin");
  assert.equal(publicMenu.publicRequestCredentials({ apiUrl: "https://unrelated.test" }), "omit");
});

test("retail landing uses shop-hosted media, escaped custom copy, readable color and product terms", async () => {
  const brand = {
    storefrontPreset: "RETAIL",
    heroTitle: "<b>New shoes</b>",
    heroSubtitle: "Just in",
    heroDescription: "Browse all styles",
    heroButtonLabel: "Find a pair",
    brandColor: "#ffffff",
    accentColor: "#2468ac",
    heroImageUrl: "/uploads/images/shoes.webp",
  };
  const fetchCatalog = async () => response(menu("Store"));
  const home = await mount(fetchCatalog, "/", true, {}, true, brand);
  try {
    assert.equal(home.element.querySelector("#home-title").textContent, "<b>New shoes</b>Just in");
    assert.equal(home.element.querySelector("#home-title b"), null);
    assert.equal(home.element.querySelector(".home-button-primary").textContent, "Find a pair");
    assert.equal(
      home.element.querySelector(".home-hero-food").src,
      "https://api.example.test/uploads/images/shoes.webp",
    );
    assert.doesNotMatch(home.element.textContent, /Good food|Dine-in|Takeaway|Featured dishes/);
    const style = home.element.querySelector(".restaurant-home").style;
    assert.equal(style.getPropertyValue("--home-accent"), "#2468ac");
    assert.notEqual(style.getPropertyValue("--home-brand"), "#ffffff");
  } finally {
    await home.close();
  }
  const catalog = await mount(fetchCatalog, "/menu?shop=south", false, {}, true, brand);
  try {
    assert.match(catalog.element.textContent, /All products/);
    assert.doesNotMatch(catalog.element.textContent, /dishes|food and drinks/);
    assert.equal(document.title, "South Tea | South Products");
  } finally {
    await catalog.close();
  }
});
test("neutral shop ignores invalid color and external cover paths", async () => {
  const page = await mount(async () => response(menu("Demo")), "/", true, {}, true, {
    storefrontPreset: "SHOP",
    brandColor: "url(https://example.test)",
    heroImageUrl: "https://example.test/image.png",
  });
  try {
    assert.equal(
      page.element.querySelector(".home-hero-food").getAttribute("src"),
      "/showcase-placeholder.svg",
    );
    assert.match(page.element.textContent, /View catalog/);
    assert.doesNotMatch(page.element.innerHTML, /url\(https:\/\/example.test\)/);
  } finally {
    await page.close();
  }
});
