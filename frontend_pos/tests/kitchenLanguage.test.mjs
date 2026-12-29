import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsx from "react/jsx-runtime";

const load = (file, dependencies, globals = {}) => {
  const exports = {};
  const javascript = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(javascript, { exports, require: dependencies, ...globals });
  return exports;
};
function setup(plugin = {}, native = true) {
  const storage = new Map();
  const settings = load(
    "../src/utils/printerSettings.ts",
    () => ({
      Capacitor: { isNativePlatform: () => native, getPlatform: () => "android" },
    }),
    {
      window: {
        localStorage: {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => storage.set(key, value),
        },
      },
    },
  );
  const service = load("../src/utils/nativeKitchenPrintService.ts", (name) => {
    if (name.endsWith("/config/runtime")) return { deployment: { demoMode: false } };
    if (name === "@capacitor/core")
      return {
        Capacitor: { isNativePlatform: () => native },
        registerPlugin: () => plugin,
      };
    if (name.endsWith("printerSettings")) return settings;
    if (name.endsWith("api/client"))
      return {
        API_BASE_URL: "https://unused.invalid",
        authStorage: { getToken: () => "mock-token" },
      };
    throw Error(`Unexpected import ${name}`);
  });
  return { service, settings, storage };
}

test("saving EN to MM updates the native configuration while enabled without starting or processing jobs", async () => {
  let language = "EN";
  const plugin = {
    configurePrinter: async (options) => {
      language = options.kitchenLanguage;
      return { enabled: true, running: true, kitchenLanguage: language };
    },
    start: () => assert.fail("A save must not restart the service"),
    enqueueOrder: () => assert.fail("A save must not enqueue or replay jobs"),
  };
  const { service, settings } = setup(plugin);
  for (const kitchenLanguage of ["MM", "EN"]) {
    const status = await service.saveAndSyncPrinterSettings({
      ...settings.DEFAULT_PRINTER_SETTINGS,
      connectionMode: "bluetooth",
      kitchenLanguage,
    });
    assert.equal(language, kitchenLanguage);
    assert.equal(status.kitchenLanguage, kitchenLanguage);
    assert.equal(settings.getPrinterSettings().kitchenLanguage, kitchenLanguage);
  }
});

test("older APK or failed synchronization surfaces an actionable error and retains the frontend choice", async () => {
  const { service, settings } = setup({});
  await assert.rejects(
    service.saveAndSyncPrinterSettings({
      ...settings.DEFAULT_PRINTER_SETTINGS,
      kitchenLanguage: "MM",
    }),
    /matching APK/,
  );
  assert.equal(settings.getPrinterSettings().kitchenLanguage, "MM");
});

test("browser saves remain supported without native calls", async () => {
  const { service, settings } = setup(
    { configurePrinter: () => assert.fail("Browser has no native service") },
    false,
  );
  assert.equal(await service.saveAndSyncPrinterSettings(settings.DEFAULT_PRINTER_SETTINGS), null);
});

test("stored frontend language normalizes casing and missing or malformed values use the legacy EN default", () => {
  const { settings, storage } = setup();
  for (const [raw, expected] of [
    [" mm ", "MM"],
    ["en", "EN"],
    ["bad", "EN"],
    [null, "EN"],
    [42, "EN"],
  ]) {
    storage.set("pos-platform.printerSettings.v1", JSON.stringify({ kitchenLanguage: raw }));
    assert.equal(settings.getPrinterSettings().kitchenLanguage, expected);
  }
  storage.clear();
  assert.equal(settings.getPrinterSettings().kitchenLanguage, "EN");
});

test("service startup passes the actual selection for legitimate MM and EN configurations", async () => {
  const starts = [];
  const { service, settings } = setup({
    start: async (options) => {
      starts.push(options);
      return {};
    },
  });
  for (const kitchenLanguage of ["MM", "EN"]) {
    await service.startNativeKitchenPrintService(
      { ...settings.DEFAULT_PRINTER_SETTINGS, kitchenLanguage },
      "Fixture",
    );
    assert.equal(starts.at(-1).kitchenLanguage, kitchenLanguage);
  }
});

test("Settings distinguishes native language, warns on mismatch or unknown status, and displays the APK revision", () => {
  const { KitchenPrintLanguageStatus } = load(
    "../src/features/admin/components/KitchenPrintLanguageStatus.tsx",
    (name) => {
      assert.equal(name, "react/jsx-runtime");
      return jsx;
    },
  );
  const render = (status) =>
    renderToStaticMarkup(
      React.createElement(KitchenPrintLanguageStatus, { selectedLanguage: "MM", status }),
    );
  const mismatch = render({ enabled: true, kitchenLanguage: "EN" });
  assert.match(mismatch, /Frontend selected kitchen language: MM/);
  assert.match(mismatch, /Native saved kitchen language: EN/);
  assert.match(mismatch, /role="alert"/);
  assert.match(render(null), /Native saved kitchen language: Unknown/);
  assert.match(render(null), /role="alert"/);
  assert.match(
    render({ enabled: false, kitchenLanguage: "EN", kitchenLanguageConfigured: false }),
    /default; no saved selection/,
  );
  const matched = render({
    enabled: true,
    kitchenLanguage: "MM",
    appVersion: "1.0",
    printingRevision: "burmese-kitchen-v1",
  });
  assert.doesNotMatch(matched, /role="alert"/);
  assert.match(matched, /burmese-kitchen-v1/);
});

const directOrder = {
  id: "language-fixture",
  orderNumber: "LANG-TEST",
  orderType: "DELIVERY",
  tableName: "Test",
  items: [
    {
      menuItem: { nameEn: "Tea", nameMy: "လက်ဖက်ရည်" },
      quantity: 1,
      unitPrice: 20,
      addOns: [{ addOn: { nameEn: "Milk", nameMy: "နို့", price: 2 } }],
      modifiers: [
        {
          modifierOption: {
            nameEn: "Hot",
            nameMy: "ပူ",
            price: 0,
            modifierGroup: { nameEn: "Temperature", nameMy: "အပူချိန်" },
          },
        },
      ],
    },
    {
      menuItem: { nameEn: "Cancelled item", nameMy: "မပုံနှိပ်ပါ" },
      quantity: 1,
      status: "CANCELLED",
    },
  ],
};

const printProfile = {
  name: "Maple Cafe",
  logoUrl: null,
  address: "10 Fictional Lane",
  phone: "0000000000",
  email: null,
  websiteUrl: null,
  taxId: "DEMO-TAX",
  receiptHeader: "Welcome",
  receiptFooter: "Come again",
};
function directPrinter(
  connectionMode,
  kitchenLanguage,
  receiptLanguage = "EN",
  profile = printProfile,
  demoMode = false,
) {
  const calls = [];
  const rendered = [];
  let html = "";
  const boundary =
    (kind) =>
    async (value, ...options) =>
      calls.push({ kind, value, options });
  const settings = {
    connectionMode,
    kitchenLanguage,
    receiptLanguage,
    paperSize: "80mm",
    autoPrint: false,
  };
  const printer = load(
    "../src/utils/printOrder.ts",
    (name) => {
      if (name.endsWith("/legacyBoxFee")) return load("../src/shared/legacyBoxFee.ts", () => ({}));
      if (name.endsWith("/config/runtime")) return { deployment: { demoMode } };
      if (name.endsWith("api/settingsApi")) return { getReceiptProfile: async () => profile };
      if (name.endsWith("api/client")) return { API_BASE_URL: "https://api.example.test" };
      if (name.endsWith("shared/shopProfile"))
        return load("../src/shared/shopProfile.ts", () => ({}));

      if (name.endsWith("printerSettings")) return { getPrinterSettings: () => settings };
      if (name.endsWith("bluetoothPrinter"))
        return {
          printEscPosBytesViaBluetooth: boundary("bluetooth-bitmap"),
          printEscPosViaBluetooth: boundary("bluetooth-text"),
        };
      if (name.endsWith("usbPrinter"))
        return {
          printEscPosBytesViaUsb: boundary("usb-bitmap"),
          printEscPosViaUsb: boundary("usb-text"),
        };
      if (name.endsWith("networkPrinter"))
        return {
          isNativeNetworkPrinterAvailable: () => true,
          printEscPosBytesViaNetwork: boundary("network_ip-bitmap"),
          printEscPosViaNetwork: boundary("network_ip-text"),
        };
      if (name.endsWith("mediumAppPrinter"))
        return { printViaMediumApp: boundary("medium_app-text") };
      if (name.endsWith("format"))
        return { formatDate: () => "2026-10-20", formatTime: () => "12:00" };
      throw Error(`Unexpected import ${name}`);
    },
    {
      document: {
        fonts: { ready: Promise.resolve() },
        createElement: (tag) => {
          assert.equal(tag, "canvas");
          return {
            getContext: () => ({
              measureText: (text) => ({ width: text.length }),
              fillRect: () => {},
              fillText: (text) => rendered.push(text),
              getImageData: (_x, _y, width, height) => ({
                data: new Uint8ClampedArray(width * height * 4).fill(255),
              }),
            }),
          };
        },
      },
      window: {
        open: () => ({
          document: {
            write: (text) => {
              html += text;
            },
            close: () => {},
          },
        }),
      },
    },
  );
  return { printer, calls, rendered, html: () => html };
}

for (const language of ["EN", "MM"]) {
  for (const mode of ["browser", "medium_app", "bluetooth", "usb", "network_ip"]) {
    for (const workflow of ["single", "session", "delivery"]) {
      test(`${workflow} ${mode} printing follows kitchen language ${language} with the opposite receipt language`, async () => {
        const fixture = directPrinter(mode, language, language === "EN" ? "MM" : "EN");
        if (workflow === "single") await fixture.printer.printKitchenTicket(directOrder);
        else if (workflow === "session")
          await fixture.printer.printKitchenSessionTicket([directOrder]);
        else await fixture.printer.printDeliverySlip([directOrder]);
        const bitmap = language === "MM" && ["bluetooth", "usb", "network_ip"].includes(mode);
        const content =
          mode === "browser"
            ? fixture.html()
            : bitmap
              ? fixture.rendered.join("\n")
              : fixture.calls[0]?.value;
        assert.equal(typeof content, "string");
        for (const [english, burmese] of [
          ["Tea", "လက်ဖက်ရည်"],
          ["Milk", "နို့"],
          ["Hot", "ပူ"],
        ]) {
          assert.ok(content.includes(language === "MM" ? burmese : english), content);
          assert.ok(!content.includes(language === "MM" ? english : burmese), content);
        }
        assert.ok(!content.includes("Cancelled item"));
        assert.ok(!content.includes("မပုံနှိပ်ပါ"));
        if (mode === "browser") assert.equal(fixture.calls.length, 0);
        else {
          assert.equal(fixture.calls.length, 1);
          assert.equal(fixture.calls[0].kind, `${mode}-${bitmap ? "bitmap" : "text"}`);
          // No alternate language bytes may be passed to the Bluetooth boundary.
          if (mode === "bluetooth" && bitmap) assert.equal(fixture.calls[0].options.length, 1);
        }
      });
    }
  }
}

test("payment receipt continues to use its independent receipt language", async () => {
  for (const receiptLanguage of ["EN", "MM"]) {
    const fixture = directPrinter(
      "browser",
      receiptLanguage === "EN" ? "MM" : "EN",
      receiptLanguage,
    );
    await fixture.printer.printPaymentReceipt({ orders: [directOrder], paymentMethod: "CASH" });
    assert.ok(fixture.html().includes(receiptLanguage === "MM" ? "လက်ဖက်ရည်" : "Tea"));
    assert.ok(!fixture.html().includes(receiptLanguage === "MM" ? "Tea" : "လက်ဖက်ရည်"));
  }
});

test("actual Settings sample reaches both the direct printer and native kitchen queue", async () => {
  const source = ts.createSourceFile(
    "SettingsPage.tsx",
    readFileSync(new URL("../src/features/admin/pages/SettingsPage.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "sampleOrder")
      initializer = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(initializer, "Find the real sample order rather than a copied test fixture");
  const sample = vm.runInNewContext(`(${initializer.getText(source)})`);
  const fixture = directPrinter("bluetooth", "EN");
  await fixture.printer.printKitchenTicket(sample);
  assert.equal(fixture.calls.length, 1);
  assert.match(fixture.calls[0].value, /Test Tea/);
  let enqueued;
  const { service } = setup({
    enqueueOrder: async (options) => {
      enqueued = options;
      return {};
    },
  });
  await service.enqueueNativeKitchenReprint(sample);
  assert.equal(enqueued.order.items.length, 1);
  assert.equal(enqueued.order.items[0].name, "Test Tea");
});

for (const mode of ["browser", "bluetooth", "usb", "network_ip", "medium_app"]) {
  test(`configured receipt profile reaches payment and delivery output through ${mode}`, async () => {
    const fixture = directPrinter(mode, "EN");
    await fixture.printer.printPaymentReceipt({
      orders: [directOrder],
      paymentMethod: "CASH",
      shopName: "Old caller name",
    });
    await fixture.printer.printDeliverySlip([directOrder], "Old caller name");
    const output =
      mode === "browser" ? fixture.html() : fixture.calls.map((call) => call.value).join("\n");
    for (const text of ["Maple Cafe", "10 Fictional Lane", "DEMO-TAX", "Welcome", "Come again"])
      assert.ok(output.includes(text), `Missing ${text}`);
    assert.ok(!output.includes("Old caller name"));
  });
}

test("browser receipt escapes profile content and uses only the deployment's uploaded logo", async () => {
  const fixture = directPrinter("browser", "EN", "EN", {
    ...printProfile,
    name: "<script>alert(1)</script>",
    receiptFooter: "<b>Bye</b>",
    logoUrl: "/uploads/images/fictional.png",
  });
  await fixture.printer.printPaymentReceipt({ orders: [directOrder], paymentMethod: "CASH" });
  assert.ok(fixture.html().includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(fixture.html().includes("https://api.example.test/uploads/images/fictional.png"));
  assert.ok(!fixture.html().includes("<b>Bye</b>"));
});

test("browser print measures the slip after removing only failed logos", async () => {
  const fixture = directPrinter("browser", "EN", "EN", {
    ...printProfile,
    logoUrl: "/uploads/images/store.png",
  });
  await fixture.printer.printPaymentReceipt({ orders: [directOrder], paymentMethod: "CASH" });
  for (const width of [0, 96]) {
    const dom = new JSDOM(fixture.html());
    const { document } = dom.window;
    try {
      Object.defineProperty(document.querySelector("img"), "naturalWidth", { value: width });
      const window = {};
      vm.runInNewContext(document.querySelector("script").textContent, {
        window,
        document,
        setTimeout() {},
      });
      window.onload();
      assert.equal(document.images.length, width ? 1 : 0);
      assert.ok(document.body.textContent.includes(printProfile.name));
    } finally {
      dom.window.close();
    }
  }
});

test("Unicode profile selects raster without changing English item names", async () => {
  const fixture = directPrinter("usb", "EN", "EN", { ...printProfile, name: "Maple ဆိုင်" });
  await fixture.printer.printPaymentReceipt({ orders: [directOrder], paymentMethod: "CASH" });
  assert.equal(fixture.calls[0].kind, "usb-bitmap");
  assert.ok(fixture.rendered.some((line) => line.includes("Maple ဆိုင်")));
  assert.ok(fixture.rendered.some((line) => line.includes("Tea")));
  assert.ok(!fixture.rendered.some((line) => line.includes("လက်ဖက်ရည်")));
});

test("demo labels survive custom receipt messages through every direct transport", async () => {
  for (const mode of ["browser", "bluetooth", "usb", "network_ip", "medium_app"]) {
    const fixture = directPrinter(
      mode,
      "EN",
      "EN",
      { ...printProfile, isDemo: true, receiptHeader: "Custom message" },
      true,
    );
    await fixture.printer.printPaymentReceipt({ orders: [directOrder], paymentMethod: "CASH" });
    await fixture.printer.printDeliverySlip([directOrder]);
    await fixture.printer.printKitchenTicket(directOrder);
    const output =
      mode === "browser" ? fixture.html() : fixture.calls.map((call) => call.value).join("\n");
    assert.ok((output.match(/DEMO - TEMPORARY DATA/g) || []).length >= 3, mode);
    assert.ok(output.includes("PAYMENTS ARE SIMULATED"), mode);
    assert.ok(output.includes("Custom message"), mode);
  }
});

test("receipt and delivery outputs subtract the saved discount once per line", async () => {
  const order = {
    ...directOrder,
    grandTotal: 41.45,
    items: [{ ...directOrder.items[0], quantity: 2, discountAmount: "2.55", lineTotal: 41.45 }],
  };
  for (const mode of ["browser", "usb", "medium_app"]) {
    for (const delivery of [true, false]) {
      const fixture = directPrinter(mode, "EN");
      if (delivery) await fixture.printer.printDeliverySlip([order]);
      else await fixture.printer.printPaymentReceipt({ orders: [order], paymentMethod: "CASH" });
      const output =
        mode === "browser" ? fixture.html() : fixture.calls.map((c) => c.value).join("\n");
      assert.equal(output.match(/Discount/g)?.length, 1, mode);
      assert.match(output, /-2\.55/);
      assert.match(output, /41\.45/);
    }
  }
});

test("combined split receipt shows each method and rejects a missing share", async () => {
  const fixture = directPrinter("browser", "EN");
  const input = {
    orders: [{ ...directOrder, grandTotal: 22 }],
    paymentMethod: "SPLIT",
    splitTenders: [
      { method: "CASH", amount: 1000, received: 2000 },
      { method: "CARD", amount: 1200, received: 1200, online: true },
    ],
  };
  await fixture.printer.printPaymentReceipt(input);
  for (const label of ["Split payment", "1. Cash", "2. Card (Sandbox)", ">32<"])
    assert.ok(fixture.html().includes(label), label);
  await assert.rejects(
    fixture.printer.printPaymentReceipt({ ...input, splitTenders: input.splitTenders.slice(0, 1) }),
  );
});
