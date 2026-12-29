import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM(
  '<title>Original</title><link rel="icon" href="/product-placeholder.svg" type="image/svg+xml"><meta name="theme-color" content="#175e55"><main></main>',
  { url: "https://package.example.test" },
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
after(() => dom.window.close());

function load(file, globals = {}) {
  const exports = {};
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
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
    File,
    ...globals,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.endsWith("/config/runtime")) return { deployment: { id: "test-package" } };
      if (name.endsWith("/config/product")) return load("config/product.ts");
      if (name.endsWith("/presentation")) return load("shared/presentation.ts");
      throw new Error("Unexpected import " + name);
    },
  });
  return exports;
}

const { BrandImage } = load("shared/BrandImage.tsx");
const { useBrandIdentity } = load("shared/useBrandIdentity.ts");
const { useStaffTheme } = load("features/admin/layout/useStaffTheme.ts");
const { presentationStyle } = load("shared/presentation.ts");

test("broken images fall back once, hide on receipts and recover on a new URL", async () => {
  const root = createRoot(document.querySelector("main"));
  const render = (src, fallback) =>
    React.act(() => root.render(React.createElement(BrandImage, { src, fallback, alt: "" })));
  const image = () => document.querySelector("img");
  const fail = () =>
    React.act(() => {
      image().dispatchEvent(new window.Event("error"));
    });
  try {
    await render("/missing.png");
    await fail();
    assert.equal(image().getAttribute("src"), "/product-placeholder.svg");
    await fail();
    assert.ok(image().hidden);
    await render("/new.png");
    assert.equal(image().hidden, false);
    assert.equal(image().getAttribute("src"), "/new.png");
    await render("/receipt.png", null);
    await fail();
    assert.ok(image().hidden);
    assert.equal(image().getAttribute("src"), "/receipt.png");
  } finally {
    await React.act(() => root.unmount());
  }
});

function Staff({ name, logoUrl, brandColor }) {
  const brand = { name, logoUrl, brandColor };
  const { dark, toggleTheme } = useStaffTheme(brand);
  useBrandIdentity(brand);
  return React.createElement("button", { onClick: toggleTheme, "aria-pressed": dark });
}

test("shop changes cancel old favicon loads, preserve the staff choice and restore the public page", async () => {
  const images = [];
  const OriginalImage = window.Image;
  window.Image = class {
    constructor() {
      images.push(this);
    }
  };
  const root = createRoot(document.querySelector("main"));
  const icon = () => document.querySelector('link[rel="icon"]');
  const color = () => document.querySelector("meta").content;
  const html = document.documentElement;
  html.style.setProperty("--primary", "#123123");
  const render = (name) =>
    React.act(() =>
      root.render(
        React.createElement(Staff, {
          name,
          logoUrl: "/" + name + ".png",
          brandColor: "#121212",
        }),
      ),
    );
  try {
    await render("First");
    await render("Second");
    assert.equal(images[0].onload, null);
    assert.equal(icon().getAttribute("href"), "/product-placeholder.svg");
    images[1].onload();
    assert.equal(icon().getAttribute("href"), "/Second.png");
    assert.equal(icon().hasAttribute("type"), false);
    assert.equal(document.title, "Second · POS Platform");
    assert.equal(color(), "#121212");
    await React.act(() => document.querySelector("button").click());
    assert.equal(window.localStorage.getItem("pos.test-package.staffTheme"), "dark");
    assert.ok(html.classList.contains("dark"));
    assert.notEqual(html.style.getPropertyValue("--primary"), "#121212");
    await render("Third");
    assert.equal(icon().getAttribute("href"), "/product-placeholder.svg");
    assert.equal(icon().type, "image/svg+xml");
    assert.ok(html.classList.contains("dark"));
  } finally {
    await React.act(() => root.unmount());
    window.Image = OriginalImage;
  }
  assert.equal(html.classList.contains("dark"), false);
  assert.equal(html.style.getPropertyValue("--primary"), "#123123");
  assert.equal(html.style.getPropertyValue("--accent"), "");
  assert.equal(document.title, "Original");
  assert.equal(color(), "#175e55");
  window.localStorage.clear();
});

test("staff mode remains usable with blocked browser storage", async () => {
  const { useStaffTheme: restrictedTheme } = load("features/admin/layout/useStaffTheme.ts", {
    window: {
      get localStorage() {
        throw new Error("denied");
      },
    },
  });
  function Toggle() {
    const { dark, toggleTheme } = restrictedTheme();
    return React.createElement("button", { onClick: toggleTheme, "aria-pressed": dark });
  }
  const root = createRoot(document.querySelector("main"));
  try {
    await React.act(() => root.render(React.createElement(Toggle)));
    const button = document.querySelector("button");
    assert.equal(button.getAttribute("aria-pressed"), "false");
    await React.act(() => button.click());
    assert.equal(button.getAttribute("aria-pressed"), "true");
  } finally {
    await React.act(() => root.unmount());
  }
});

test("light and dark actions keep readable labels for extreme shop colors", () => {
  const luminance = (color) =>
    color
      .slice(1)
      .match(/../g)
      .reduce((sum, pair, index) => {
        const value = parseInt(pair, 16) / 255;
        return (
          sum +
          [0.2126, 0.7152, 0.0722][index] *
            (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
  for (const dark of [true, false]) {
    for (const color of [
      "#ffffff",
      "#000000",
      "#00ff00",
      "#0000ff",
      "#777777",
      "#777677",
      "invalid",
    ]) {
      const style = presentationStyle({ brandColor: color, accentColor: color }, dark);
      for (const key of ["--primary", "--accent", "--sidebar-primary"]) {
        const high = luminance(style[key]) + 0.05;
        const low = luminance(style[key + "-foreground"]) + 0.05;
        assert.ok(Math.max(high / low, low / high) >= 4.5, color + " " + key);
      }
    }
  }
});

test("uploads reject empty, oversized and unsupported files before decoding", async () => {
  const { prepareImage } = load("shared/imageUpload.ts");
  for (const file of [
    { type: "image/svg+xml", size: 12 },
    { type: "image/png", size: 0 },
    { type: "image/jpeg", size: 5242881 },
  ]) {
    await assert.rejects(prepareImage(file, "item"), /5 MB/);
  }
  for (const type of ["image/webp", "image/png", "image/jpeg", "image/jpg"]) {
    const file = { type, size: 5242880 };
    assert.equal(await prepareImage(file, "logo"), file);
  }
});

test("JPEG processing preserves aspect ratio, uses the right limit and keeps smaller originals", async () => {
  const file = new File(["original"], "sample.jpg", { type: "image/jpeg" });
  let closes = 0;
  let encoded = "tiny";
  const canvas = {
    getContext: () => ({ drawImage() {} }),
    toBlob: (resolve, type) => resolve(new Blob([encoded], { type })),
  };
  const { prepareImage } = load("shared/imageUpload.ts", {
    createImageBitmap: async () => ({ width: 1200, height: 2400, close: () => closes++ }),
    document: { createElement: () => canvas },
  });
  for (const [purpose, size] of Object.entries({ logo: 640, item: 1280, cover: 1920 })) {
    const result = await prepareImage(file, purpose);
    assert.equal(canvas.height, size);
    assert.equal(canvas.width, size / 2);
    assert.ok(result.size < file.size);
    assert.equal(result.name, file.name);
    assert.equal(result.type, file.type);
  }
  encoded = "larger than original";
  assert.equal(await prepareImage(file, "logo"), file);
  assert.equal(closes, 4);
});
