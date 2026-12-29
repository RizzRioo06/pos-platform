import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import React, { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsx from "react/jsx-runtime";
import * as router from "react-router-dom";
import { JSDOM } from "jsdom";

function load(file, dependencies, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(
    readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("import.meta.env", "__env"),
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
    URLSearchParams,
    __env: {},
    window: { location: { hostname: "test" } },
    require: dependencies,
    ...globals,
  });
  return exports;
}

test("the public root shows the homepage; table QR and admin roots keep their destinations", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://restaurant.test/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { HomeRoute } = load("../src/routes/HomeRoute.tsx", (name) => {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsx;
    if (name === "react-router-dom") return router;
    if (name.includes("RestaurantHomePage"))
      return { RestaurantHomePage: () => React.createElement("h1", null, "Restaurant homepage") };
    throw new Error(`Unexpected dependency: ${name}`);
  });
  const Destination = ({ label }) => {
    const location = router.useLocation();
    return React.createElement("p", null, `${label}${location.search}`);
  };
  const cases = [
    ["/", false, "Restaurant homepage"],
    ["/?campaign=facebook", false, "Restaurant homepage"],
    ["/?tableId=table-6&orderMode=DINE_IN", false, "QR ordering?tableId=table-6&orderMode=DINE_IN"],
    ["/waiter?tableId=table-6", false, "QR ordering?tableId=table-6"],
    ["/delivery", false, "Delivery ordering"],
    ["/", true, "Admin entry"],
    ["/?tableId=table-6", true, "Admin entry"],
  ];
  try {
    for (const [url, admin, expected] of cases) {
      const root = createRoot(document.getElementById("root"));
      try {
        await act(async () =>
          root.render(
            React.createElement(
              router.MemoryRouter,
              { initialEntries: [url] },
              React.createElement(
                Suspense,
                { fallback: "Loading" },
                React.createElement(
                  router.Routes,
                  null,
                  React.createElement(router.Route, {
                    path: "/",
                    element: React.createElement(HomeRoute, { isAdminHost: admin }),
                  }),
                  React.createElement(router.Route, {
                    path: "/waiter",
                    element: React.createElement(Destination, { label: "QR ordering" }),
                  }),
                  React.createElement(router.Route, {
                    path: "/delivery",
                    element: React.createElement(Destination, { label: "Delivery ordering" }),
                  }),
                  React.createElement(router.Route, {
                    path: "/admin",
                    element: React.createElement(Destination, { label: "Admin entry" }),
                  }),
                ),
              ),
            ),
          ),
        );
        assert.equal(document.getElementById("root").textContent, expected, url);
      } finally {
        await act(async () => root.unmount());
      }
    }
  } finally {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act;
    dom.window.close();
  }
});

test("the English showcase ignores staff language preferences and keeps shop contacts without ordering links", () => {
  for (const language of ["EN", "MM", "TH"]) {
    const { RestaurantHomePage } = load(
      "../src/features/customer/pages/RestaurantHomePage.tsx",
      function dependencies(name) {
        if (name.endsWith("/config/runtime"))
          return {
            deployment: {
              publicUrl: "https://shop.example.test",
              publicIndexing: true,
              id: "test-shop",
              apiUrl: "https://api.example.test",
              defaultShop: "main",
              catalogue: [{ id: "main", label: "Our shop", apiUrl: "https://api.example.test" }],
            },
          };
        if (name.endsWith("/shared/BrandImage")) return load("../src/shared/BrandImage.tsx", dependencies);
        if (name.endsWith("/config/product")) return load("../src/config/product.ts", dependencies);
        if (name.endsWith("/shared/useBrandIdentity")) return load("../src/shared/useBrandIdentity.ts", dependencies);
        if (name.endsWith("/presentation")) return load("../src/shared/presentation.ts", dependencies);
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "react-router-dom") return router;
        if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
        if (name.includes("LanguageContext"))
          return { useLanguage: () => ({ language, setLanguage() {} }) };
        if (name.endsWith(".css")) return {};
        if (name.endsWith("/PublicLegalLinks"))
          return load("../src/features/customer/components/PublicLegalLinks.tsx", dependencies);
        if (name.endsWith("/publicMetadata"))
          return load("../src/features/customer/publicMetadata.ts", dependencies);
        if (name.endsWith("/ShopLocator"))
          return load("../src/features/customer/components/ShopLocator.tsx", dependencies);
        if (name.endsWith("/ContactIcon"))
          return load("../src/features/customer/components/ContactIcon.tsx", (dependency) => {
            if (dependency === "react") return React;
            if (dependency === "react/jsx-runtime") return jsx;
            return new Proxy({}, { get: () => () => null });
          });
        if (name.includes("settingsApi"))
          return { getShopSettings: () => assert.fail("SSR must not fetch shop settings") };
        if (name.includes("customerMenuApi"))
          return { getCustomerMenu: () => assert.fail("SSR must not fetch menu data") };
        if (name.includes("customerTypes")) return {};
        if (name.endsWith("/utils/format")) return {};
        if (name.endsWith("/usePublicPrices")) return { usePublicPrices: () => false };
        if (name.endsWith("/useShowcaseCarousel"))
          return load("../src/features/customer/useShowcaseCarousel.ts", () => React);
        if (name.endsWith("/PublicMenuLanguagePicker"))
          return load(
            "../src/features/customer/components/PublicMenuLanguagePicker.tsx",
            dependencies,
          );
        if (name.endsWith("/usePublicShop"))
          return load("../src/features/customer/usePublicShop.ts", dependencies);
        if (name.endsWith("/shared/shopProfile"))
          return load("../src/shared/shopProfile.ts", dependencies);
        if (name.endsWith("/publicMenu"))
          return load("../src/features/customer/publicMenu.ts", dependencies);
        if (name.endsWith("/showcase"))
          return load("../src/features/customer/showcase.ts", () => ({}));
        if (name.endsWith("/showcaseCopy"))
          return load("../src/features/customer/showcaseCopy.ts", () => ({}));
        throw new Error(`Unexpected dependency: ${name}`);
      },
    );
    const html = renderToStaticMarkup(
      React.createElement(router.MemoryRouter, null, React.createElement(RestaurantHomePage)),
    );
    assert.doesNotMatch(html, /href="\/(?:waiter|delivery|customer\/cart)/);
    assert.match(html, /href="\/menu\?shop=main"/);
    assert.match(html, /Your shop/);
    assert.equal((html.match(/<iframe /g) ?? []).length, 0);
    assert.match(html, /class="home-location-select"/);
    assert.doesNotMatch(html, /Ahnyar|Chiang|0000000001|demo-map/);
    assert.match(html, /id="home-title"/);
    assert.match(html, /id="shops"/);
    assert.match(html, /id="contact"/);
    assert.doesNotMatch(html, /href="undefined"|href="#line"/);
    assert.match(html, /lang="en"/);
    assert.match(html, /class="home-menu-language"/);
    assert.match(html, /<option value="en" lang="en" selected="">English<\/option>/);
    assert.match(html, /href="#top"/);
  }
});

test("a shared hosted demo exposes staff login and authenticated kitchen routes while retaining the customer homepage", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://demo.product.test/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    for (const [path, hostedDemo, role, expected] of [
      ["/", true, null, "Customer homepage"],
      ["/login", true, null, "Staff login"],
      ["/admin/kitchen", true, null, "Staff login"],
      ["/admin/kitchen", true, "ADMIN", "Kitchen page"],
      ["/admin/kitchen", true, "WAITER", "Kitchen page"],
      ["/login", false, null, "Customer ordering"],
    ]) {
      const state = {
        user: role ? { role } : null,
        token: role ? "test-token" : null,
        status: role ? "authenticated" : "unauthenticated",
        bootstrap() {},
        clearAuth() {},
      };
      const useAuthStore = (selector) => selector(state);
      useAuthStore.getState = () => state;
      const passthrough = ({ children }) => children;
      const dependencies = (name) => {
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "react-router-dom")
          return {
            ...router,
            BrowserRouter: ({ children }) =>
              React.createElement(router.MemoryRouter, { initialEntries: [path] }, children),
          };
        if (name === "react-hot-toast") return { Toaster: () => null };
        if (name.endsWith("/OrderingLayout")) return { OrderingLayout: router.Outlet };
        if (name.includes("CustomerCartContext")) return { CustomerCartProvider: passthrough };
        if (name.includes("CustomerOrderStatusListener"))
          return { CustomerOrderStatusListener: () => null };
        if (name.includes("RequireAuth"))
          return load("../src/routes/RequireAuth.tsx", dependencies);
        if (name.includes("HomeRoute"))
          return { HomeRoute: () => React.createElement("p", null, "Customer homepage") };
        if (name.includes("publicMenu")) return { PUBLIC_MENU_ENABLED: true };
        if (name.includes("adminAccess")) return { getDefaultAdminPath: () => "/admin/orders" };
        if (name.includes("api/client")) return { setUnauthorizedHandler() {} };
        if (name.includes("authStore")) return { useAuthStore };
        if (name.includes("config/runtime")) return { deployment: { hostedDemo, workspaceId: "" } };
        if (name.includes("AdminLayout"))
          return { AdminLayout: () => React.createElement(router.Outlet) };
        if (name.includes("LoginPage"))
          return { LoginPage: () => React.createElement("p", null, "Staff login") };
        if (name.includes("KitchenPage"))
          return { KitchenPage: () => React.createElement("p", null, "Kitchen page") };
        if (name.includes("CustomerOrderModePage"))
          return {
            CustomerOrderModePage: () => React.createElement("p", null, "Customer ordering"),
          };
        if (name.includes("Skeleton")) return { Skeleton: () => null };
        throw Error(`Unexpected hosted route dependency ${name}`);
      };
      const { default: App } = load("../src/app/App.tsx", dependencies, {
        window: dom.window,
        localStorage: dom.window.localStorage,
      });
      const root = createRoot(document.getElementById("root"));
      try {
        await act(async () => root.render(React.createElement(App)));
        assert.equal(
          document.getElementById("root").textContent,
          expected,
          `${path}: hosted=${hostedDemo}, role=${role}`,
        );
      } finally {
        await act(() => root.unmount());
      }
    }
  } finally {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act;
    dom.window.close();
  }
});
