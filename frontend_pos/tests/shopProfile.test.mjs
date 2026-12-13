import { sharedUiLoader } from "./helpers/sharedUi.mjs";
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

async function mount(api) {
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
      FormData,
      URL,
      require(name) {
        if (/\/shared\/ui\//.test(name)) return shared(name);
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "lucide-react") return { Store: () => null };
        if (name === "react-hot-toast") return { __esModule: true, default: { success() {} } };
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
  const Card = load("features/admin/components/ShopProfileCard.tsx").ShopProfileCard;
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await flush(() => root.render(React.createElement(Card)));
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
