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

async function mount(api) {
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
      require(name) {
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "lucide-react") return { Globe: () => null };
        if (name === "react-hot-toast")
          return { __esModule: true, default: { success() {}, error() {} } };
        if (name.endsWith("/utils/errors")) return { getErrorMessage: (_, fallback) => fallback };
        if (name.endsWith("/settingsApi")) return load("api/settingsApi.ts");
        if (name === "./client") return { api };
        throw Error(`Unexpected dependency: ${name}`);
      },
    });
    return exports;
  }
  const Component = load("features/admin/components/ShowcaseSettingsCard.tsx").ShowcaseSettingsCard;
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
