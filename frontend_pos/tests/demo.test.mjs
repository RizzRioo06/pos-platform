import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { demoConfiguration } from "../../scripts/demo-config.mjs";
const dom = new JSDOM("<html><body></body></html>", { url: "http://localhost:5175" });
for (const key of ["window", "document", "HTMLElement", "Node", "MutationObserver"])
  globalThis[key] = key === "window" ? dom.window : dom.window[key];
const restoreDialogDom = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react"),
  jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
after(async () => {
  await new Promise((done) => setTimeout(done, 10));
  restoreDialogDom();
  dom.window.close();
});
const account = {
  role: "ADMIN",
  name: "Demo Administrator",
  email: "admin@pos.com",
  password: "fixture-demo-password",
};
function modules(mode, fetchImpl, workspaceId = "", hostedDemo = false) {
  const orderingShop = { apiUrl: "https://package.example.test" };
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const code = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    vm.runInNewContext(code, {
      exports,
      window,
      document,
      AbortController,
      fetch: fetchImpl,
      require(name) {
        if (
          /\/shared\/ui\/(Button|Fields|FormField|Card)$/.test(name) ||
          /^\.\/(Button|Fields|FormField|DialogFrame)$/.test(name)
        )
          return shared(name);
        if (name.endsWith("/shared/BrandImage")) return load("shared/BrandImage.tsx");
        if (name.endsWith("/config/product")) return load("config/product.ts");
        if (name.endsWith("/useStaffTheme")) return load("features/admin/layout/useStaffTheme.ts");
        if (name.endsWith("/presentation")) return load("shared/presentation.ts");
        if (name.endsWith("/shared/useBrandIdentity")) return load("shared/useBrandIdentity.ts");
        if (name.endsWith("/shared/shopProfile")) return load("shared/shopProfile.ts");
        if (name.endsWith("/publicMenu"))
          return { ORDERING_SHOP: orderingShop, publicRequestCredentials: () => "omit" };
        if (name.endsWith("/customer/usePublicShop"))
          return load("features/customer/usePublicShop.ts");
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name.endsWith("/config/runtime"))
          return {
            deployment: { demoMode: mode, workspaceId, hostedDemo, id: "pos-platform-hosted-demo" },
          };
        if (name.endsWith("/api/client"))
          return {
            API_BASE_URL: "http://127.0.0.1:4002",
            AUTH_TOKEN_KEY: "pos.pos-platform-demo.authToken",
          };
        if (name === "./context" || name.endsWith("/demo/context")) return load("demo/context.ts");
        if (name === "./storage") return load("demo/storage.ts");
        if (name === "./WorkspaceControls") return load("demo/WorkspaceControls.tsx");

        if (name === "axios") return { default: { isAxiosError: () => false } };
        if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
        if (name === "react-router-dom") return { useNavigate: () => () => {} };
        if (name === "react-hot-toast") return { default: { error() {}, success() {} } };
        if (name === "react-hook-form")
          return {
            useForm: () => ({
              register: () => ({}),
              handleSubmit: (action) => action,
              formState: { errors: {}, isSubmitting: false },
            }),
          };
        if (name.endsWith("/stores/authStore"))
          return { useAuthStore: (selector) => selector({ login() {} }) };
        if (name.endsWith("/amounts")) return load("shared/amounts.ts");
        if (name.endsWith("/utils/format")) return load("utils/format.ts");
        if (name.endsWith("/utils/errors")) return { getErrorMessage: (error) => error.message };
        if (name.endsWith("/adminAccess")) return { getDefaultAdminPath: () => "/admin" };
        if (name.endsWith("/RestaurantSwitchControl"))
          return { RestaurantSwitchControl: () => null };
        throw new Error(`Unexpected module ${name}`);
      },
    });
    return exports;
  }
  return { load };
}
const flush = async (action) =>
  React.act(async () => {
    await action?.();
  });
async function mount(mode, fetcher, content, workspaceId = "", hostedDemo = false) {
  window.localStorage.clear();
  window.sessionStorage.clear();
  const { load } = modules(mode, fetcher, workspaceId, hostedDemo);
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  const Guard = load("demo/RuntimeGuard.tsx").RuntimeGuard;
  await flush(() =>
    root.render(
      React.createElement(
        Guard,
        null,
        content ? content(load) : React.createElement("p", null, "Application ready"),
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
const response = (data) => Promise.resolve({ ok: true, json: async () => ({ data }) });

test("demo setup generates independent secrets and browser values contain no database credentials", () => {
  const files = demoConfiguration(),
    second = demoConfiguration();
  assert.equal(Object.keys(files).length, 3);
  assert.ok(files["backend_pos/.env.demo"].includes("127.0.0.1:55434/pos_platform_demo"));
  assert.ok(files["backend_pos/.env.demo"] !== second["backend_pos/.env.demo"]);
  assert.ok(
    !/JWT_SECRET|DATABASE_URL|POSTGRES_PASSWORD/.test(files["frontend_pos/.env.demo.local"]),
  );
});
test("demo reset clears only product storage and defaults to manual browser previews", () => {
  const { prepareDemoStorage } = modules(false, () => {}).load("demo/storage.ts");
  const local = window.localStorage,
    session = window.sessionStorage;
  local.clear();
  session.clear();
  local.setItem("unrelated-site", "preserve");
  local.setItem("pos-platform.customer.drafts.v1", "old-draft");
  local.setItem("pos.pos-platform-demo.authToken", "old-token");
  session.setItem("pos-platform.customer.sessionOrders.v2", "old-order");
  assert.equal(
    prepareDemoStorage(local, session, "pos.pos-platform-demo.authToken", "first"),
    false,
  );
  assert.equal(local.getItem("unrelated-site"), "preserve");
  assert.equal(local.getItem("pos.pos-platform-demo.authToken"), null);
  assert.equal(session.getItem("pos-platform.customer.sessionOrders.v2"), null);
  assert.deepEqual(JSON.parse(local.getItem("pos-platform.printerSettings.v1")), {
    connectionMode: "browser",
    autoPrint: false,
  });
  local.setItem("pos-platform.customer.drafts.v1", "new-draft");
  assert.equal(
    prepareDemoStorage(local, session, "pos.pos-platform-demo.authToken", "first"),
    false,
  );
  assert.equal(local.getItem("pos-platform.customer.drafts.v1"), "new-draft");
  assert.equal(
    prepareDemoStorage(local, session, "pos.pos-platform-demo.authToken", "second"),
    true,
  );
  assert.equal(local.getItem("pos-platform.customer.drafts.v1"), null);
});
test("verified demo shows the persistent notice and public login details", async () => {
  const calls = [];
  const view = await mount(
    true,
    (url, options) => {
      calls.push({ url, options });
      return response({ demoMode: true, generation: "demo-one", accounts: [account] });
    },
    (load) => React.createElement(load("features/admin/pages/LoginPage.tsx").LoginPage),
  );
  try {
    assert.ok(view.element.querySelector('[aria-label="Demo environment"]'));
    assert.match(view.element.textContent, /simulated/);
    assert.match(view.element.textContent, /Public demo logins/);
    assert.equal(view.element.querySelector("h1").textContent, "POS Platform");
    assert.equal(view.element.querySelector("img").getAttribute("src"), "/product-placeholder.svg");
    assert.match(view.element.textContent, /admin@pos.com/);
    assert.equal(calls[0].options.credentials, "omit");
  } finally {
    await view.close();
  }
});
test("normal shop login has no demo accounts or simulation notice", async () => {
  const view = await mount(
    false,
    (url) =>
      url === "https://package.example.test/api/v1/settings/shop"
        ? Promise.resolve({
            ok: true,
            json: async () => ({
              success: true,
              data: { name: "Willow Studio", logoUrl: "/uploads/images/willow.png" },
            }),
          })
        : response({ demoMode: false }),
    (load) => React.createElement(load("features/admin/pages/LoginPage.tsx").LoginPage),
  );
  try {
    assert.equal(view.element.querySelector("h1").textContent, "Willow Studio");
    assert.equal(
      view.element.querySelector("img").src,
      "https://package.example.test/uploads/images/willow.png",
    );
    assert.doesNotMatch(
      view.element.textContent,
      /admin@pos.com|Public demo logins|SIMULATED|FICTIONAL/,
    );
  } finally {
    await view.close();
  }
});
test("private workspace renders owner controls and credentials stay on same-origin requests", async () => {
  const calls = [],
    id = "a".repeat(32);
  const view = await mount(
    true,
    (url, options) => {
      calls.push(options);
      return response({
        demoMode: true,
        generation: "visitor-one",
        workspace: { id, idleExpiresAt: Date.now() + 60000, hardExpiresAt: Date.now() + 120000 },
      });
    },
    null,
    id,
  );
  try {
    assert.match(view.element.textContent, /Reset my workspace/);
    assert.match(view.element.textContent, /End workspace/);
    assert.equal(calls[0].credentials, "same-origin");
    assert.equal(view.element.querySelector('a[href="/login"]').textContent, "Staff login");
  } finally {
    await view.close();
  }
});
test("private workspace refuses another workspace runtime and removes controls when unavailable", async () => {
  const id = "a".repeat(32);
  const view = await mount(
    true,
    () =>
      response({ demoMode: true, generation: "visitor-one", workspace: { id: "b".repeat(32) } }),
    null,
    id,
  );
  try {
    assert.match(view.element.textContent, /configuration mismatch/);
    assert.doesNotMatch(view.element.textContent, /Application ready|Reset my workspace/);
  } finally {
    await view.close();
  }
  const offline = await mount(
    true,
    async () => {
      throw new Error("Expired");
    },
    null,
    id,
  );
  try {
    assert.match(offline.element.textContent, /Workspace expired or unavailable/);
    assert.ok(offline.element.querySelector('a[href="http://127.0.0.1:5180"]'));
  } finally {
    await offline.close();
  }
});
test("demo website blocks a normal backend and can recover after explicit retry", async () => {
  let mode = false;
  const view = await mount(true, () =>
    response({ demoMode: mode, generation: "demo-one", accounts: [account] }),
  );
  try {
    assert.match(view.element.textContent, /configuration mismatch/);
    assert.doesNotMatch(view.element.textContent, /Application ready/);
    mode = true;
    await flush(() => view.element.querySelector("button").click());
    assert.match(view.element.textContent, /Application ready/);
  } finally {
    await view.close();
  }
});
test("demo cannot render application controls when the API is unavailable", async () => {
  const view = await mount(true, async () => {
    throw new Error("offline");
  });
  try {
    assert.match(view.element.textContent, /Demo API is unavailable/);
    assert.doesNotMatch(view.element.textContent, /Application ready/);
  } finally {
    await view.close();
  }
});
test("payment dialog explicitly identifies both simulated methods", async () => {
  const { load } = modules(true, () => {});
  const Context = load("demo/context.ts").DemoContext;
  const Dialog = load("shared/ui/PaymentMethodDialog.tsx").PaymentMethodDialog;
  const recorded = [];
  const rootElement = document.createElement("div");
  document.body.append(rootElement);
  const root = createRoot(rootElement);
  try {
    await flush(() =>
      root.render(
        React.createElement(
          Context.Provider,
          { value: { demoMode: true } },
          React.createElement(Dialog, {
            review: { totalAmount: 50, orders: [{ id: "demo-order" }] },
            title: "Payment",
            onConfirm(...args) {
              recorded.push(args);
            },
            onCancel() {},
          }),
        ),
      ),
    );
    assert.match(document.querySelector("[role=dialog]").textContent, /No money will be moved/);
    assert.match(document.querySelector("[role=dialog]").textContent, /Simulate PromptPay/);
    await flush(() =>
      [...document.querySelector("[role=dialog]").querySelectorAll("button")]
        .find((button) => button.textContent.trim() === "Cash")
        .click(),
    );
    assert.match(document.querySelector("[role=dialog]").textContent, /Simulate Cash/);
    const choose = (label) =>
      flush(() =>
        [...document.querySelectorAll("[role=dialog] button")]
          .find((entry) => entry.textContent.trim() === label)
          .click(),
      );
    await choose("Simulate PromptPay");
    assert.equal(recorded.length, 0);
    await choose("Confirm simulation");
    assert.deepEqual(recorded, [["PROMPTPAY", undefined, true]]);
  } finally {
    await flush(() => root.unmount());
    rootElement.remove();
  }
});

test("every exported demo report page is labelled and normal reports are untouched", () => {
  const { stampDemoReport } = modules(false, () => {}).load("demo/report.ts");
  let page = 0;
  const labels = [];
  const doc = {
    internal: { pageSize: { height: 297 } },
    getNumberOfPages: () => 3,
    setPage: (value) => {
      page = value;
    },
    setFontSize() {},
    setTextColor() {},
    text: (label, x, y) => labels.push({ page, label, x, y }),
  };
  stampDemoReport(doc, false);
  assert.equal(labels.length, 0);
  stampDemoReport(doc, true);
  assert.deepEqual(
    labels.map((row) => row.page),
    [1, 2, 3],
  );
  for (const row of labels) {
    assert.match(row.label, /DEMO.*FICTIONAL.*SIMULATED/);
    assert.equal(row.y, 291);
  }
});

test("hosted runtime retains the access cookie, labels the shared demo and rejects another deployment", async () => {
  const calls = [];
  const view = await mount(
    true,
    (_url, options) => {
      calls.push(options);
      return response({
        demoMode: true,
        deploymentId: "pos-platform-hosted-demo",
        generation: "hosted-one",
      });
    },
    null,
    "",
    true,
  );
  try {
    assert.equal(calls[0].credentials, "same-origin");
    assert.match(view.element.textContent, /Shared shop/);
    assert.doesNotMatch(view.element.textContent, /LOCAL DEMO/);
    assert.equal(view.element.querySelector('a[href="/login"]').textContent, "Staff login");
  } finally {
    await view.close();
  }
  const wrong = await mount(
    true,
    () => response({ demoMode: true, deploymentId: "another-demo", generation: "hosted-one" }),
    null,
    "",
    true,
  );
  try {
    assert.match(wrong.element.textContent, /configuration mismatch/);
    assert.doesNotMatch(wrong.element.textContent, /Application ready/);
  } finally {
    await wrong.close();
  }
});
