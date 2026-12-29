import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<html><body></body></html>", { url: "https://pos.test" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const jsx = await import("react/jsx-runtime");
const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
const exports = {};
vm.runInNewContext(compile("../src/utils/kitchenReprintIntent.ts"), {
  exports,
  crypto: globalThis.crypto,
});
const { KitchenReprintIntents } = exports;
const earlier = {
  id: "earlier",
  orderNumber: "EARLIER",
  createdAt: "2026-10-18T02:00:00Z",
  paymentStatus: "UNPAID",
  items: [{ id: "item-a", quantity: 1, manualName: "Tea" }],
};
const newest = {
  ...earlier,
  id: "newest",
  orderNumber: "NEWEST",
  createdAt: "2026-10-18T03:00:00Z",
  items: [{ id: "item-b", quantity: 2, manualName: "Rice", customerNote: "No chilli" }],
};
const fixture = [newest, earlier];
const review = (ids) => ({
  orders: fixture.filter((order) => ids.includes(order.id)),
  previewToken: `review:${ids.join(",")}`,
  expiresAt: "2030-01-01",
});
const draft = {
  reason: "Paper was damaged",
  sameSeatingConfirmed: false,
  paperSize: "80mm",
  kitchenLanguage: "EN",
};
const memory = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};
function load(api, kitchenLanguage = "EN") {
  const exports = {};
  vm.runInNewContext(compile("../src/features/admin/components/KitchenReprintDialog.tsx"), {
    exports,
    window: globalThis.window,
    require: (name) => {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.endsWith("printJobApi")) return api;
      if (name.endsWith("printerSettings"))
        return { getPrinterSettings: () => ({ paperSize: "80mm", kitchenLanguage }) };
      if (name.endsWith("errors")) return { getErrorMessage: (error) => error.message };
      if (name.endsWith("format"))
        return { formatDate: (value) => value, formatTime: (value) => value };
      throw Error(`Unexpected dependency ${name}`);
    },
  });
  return exports.KitchenReprintDialog;
}
async function mount(api, extra = {}, kitchenLanguage = "EN") {
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  const queued = [];
  const Component = load(api, kitchenLanguage);
  const props = {
    scope: "user:table-a",
    label: "Table A",
    orders: fixture,
    latestOrderId: "newest",
    intents: new KitchenReprintIntents(memory()),
    onClose() {},
    onQueued: (job) => queued.push(job),
    ...extra,
  };
  await React.act(async () => {
    root.render(React.createElement(Component, props));
  });
  return {
    element,
    props,
    queued,
    close: async () => {
      await React.act(async () => root.unmount());
      element.remove();
    },
  };
}
const button = (element, text) =>
  [...element.querySelectorAll("button")].find((button) => button.textContent === text);
const confirmItems = async (element) =>
  React.act(async () => {
    const checks = element.querySelectorAll('[role="dialog"] input[type="checkbox"]');
    checks[checks.length - 1].click();
  });
after(() => dom.window.close());

for (const language of ["MM", "EN"]) {
  test(`confirmed reprint preserves the explicit ${language} printer setting`, async () => {
    const requests = [];
    const ui = await mount(
      {
        previewKitchenReprint: async (ids) => review(ids),
        submitKitchenReprint: async (body) => {
          requests.push(body);
          return { id: "isolated-job" };
        },
      },
      {},
      language,
    );
    try {
      assert.equal(button(ui.element, "Confirm kitchen reprint").disabled, true);
      await confirmItems(ui.element);
      await React.act(async () => button(ui.element, "Confirm kitchen reprint").click());
      assert.equal(requests.length, 1);
      assert.equal(requests[0].kitchenLanguage, language);
      assert.equal(requests[0].confirmed, true);
    } finally {
      await ui.close();
    }
  });
}

test("dialog defaults to newest order and requires explicit item confirmation", async () => {
  const reviews = [];
  let sends = 0;
  const ui = await mount({
    previewKitchenReprint: async (ids) => {
      reviews.push([...ids]);
      return review(ids);
    },
    submitKitchenReprint: async () => {
      sends++;
      return { id: "job" };
    },
  });
  try {
    assert.deepEqual(reviews, [["newest"]]);
    assert(ui.element.textContent.includes("2 × Rice"));
    assert(ui.element.textContent.includes("No chilli"));
    assert.equal(button(ui.element, "Confirm kitchen reprint").disabled, true);
    await confirmItems(ui.element);
    assert.equal(button(ui.element, "Confirm kitchen reprint").disabled, false);
    await React.act(async () => button(ui.element, "Confirm kitchen reprint").click());
    assert.equal(sends, 1);
    assert.equal(ui.queued.length, 1);
  } finally {
    await ui.close();
  }
});

test("actual confirm handler rejects rapid repeated clicks while the response is slow", async () => {
  let finish;
  let sends = 0;
  const ui = await mount({
    previewKitchenReprint: async (ids) => review(ids),
    submitKitchenReprint: async () => {
      sends++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  try {
    await confirmItems(ui.element);
    await React.act(async () => {
      const submit = button(ui.element, "Confirm kitchen reprint");
      submit.click();
      submit.click();
      submit.click();
    });
    assert.equal(sends, 1);
    assert.equal(button(ui.element, "Waiting…").disabled, true);
    await React.act(async () => finish({ id: "one-job" }));
    assert.equal(ui.queued.length, 1);
  } finally {
    await ui.close();
  }
});

test("multi-order review lists each order and requires same-seating attestation", async () => {
  const ui = await mount({ previewKitchenReprint: async (ids) => review(ids) });
  try {
    await React.act(async () => ui.element.querySelectorAll("input[type=checkbox]")[1].click());
    assert(ui.element.textContent.includes("1 × Tea"));
    assert(ui.element.textContent.includes("2 × Rice"));
    let checks = ui.element.querySelectorAll("input[type=checkbox]");
    await React.act(async () => checks[checks.length - 1].click());
    assert.equal(button(ui.element, "Confirm kitchen reprint").disabled, true);
    checks = ui.element.querySelectorAll("input[type=checkbox]");
    await React.act(async () => checks[checks.length - 2].click());
    assert.equal(button(ui.element, "Confirm kitchen reprint").disabled, false);
  } finally {
    await ui.close();
  }
});

test("reopening a reused table displays the unresolved earlier review instead of silently changing its items", async () => {
  const intents = new KitchenReprintIntents(memory());
  await assert.rejects(
    intents.submit("user:table-a", draft, review(["earlier"]), async () => {
      throw Error("lost response");
    }),
  );
  let previewCalls = 0;
  const ui = await mount(
    {
      previewKitchenReprint: async () => {
        previewCalls++;
        throw Error("must retain review");
      },
    },
    { intents, orders: [newest] },
  );
  try {
    assert.equal(previewCalls, 0);
    assert(ui.element.textContent.includes("1 × Tea"));
    assert(!ui.element.textContent.includes("2 × Rice"));
    assert.equal(button(ui.element, "Retry this reprint request").disabled, true);
    assert(ui.element.textContent.includes("Its orders may differ from the current table"));
  } finally {
    await ui.close();
  }
});

test("an unresolved request can be resolved without submitting another print", async () => {
  const intents = new KitchenReprintIntents(memory());
  await assert.rejects(
    intents.submit("user:table-a", draft, review(["earlier"]), async () => {
      throw Error("lost");
    }),
  );
  const id = intents.pending("user:table-a").request.intentId;
  let closes = 0;
  const ui = await mount(
    {
      closeUnacceptedKitchenReprint: async (request) => {
        closes++;
        assert.equal(request.intentId, id);
        return { id: "closed-job", status: "CANCELLED" };
      },
      submitKitchenReprint: async () => assert.fail("no new print"),
    },
    { intents },
  );
  const previous = window.confirm;
  window.confirm = () => true;
  try {
    await React.act(async () => button(ui.element, "Resolve without another ticket").click());
    assert.equal(closes, 1);
    assert.equal(intents.pending("user:table-a"), null);
    assert.equal(ui.queued[0].status, "CANCELLED");
  } finally {
    window.confirm = previous;
    await ui.close();
  }
});

test("Orders page Reprint opens the real review dialog before any print request", async () => {
  const source = {
    ...newest,
    orderNumber: "SYNTHETIC-ORD-20261020-049",
    items: newest.items.map((item) => ({
      ...item,
      manualPrintToKitchen: true,
      sendToKitchen: true,
    })),
    orderType: "DINE_IN",
    status: "OPEN",
    tableId: "synthetic-table-2",
    table: { id: "synthetic-table-2", name: "Table 2" },
    subtotal: 10,
    grandTotal: 10,
  };
  const previews = [];
  const sends = [];
  const api = {
    createPrintJob: async () => assert.fail("Reprint must never call the generic printing API"),
    previewKitchenReprint: async (ids) => {
      previews.push([...ids]);
      return { ...review(ids), orders: [source] };
    },
    submitKitchenReprint: async (request) => {
      sends.push(request);
      return { id: "simulated-job", status: "QUEUED" };
    },
  };
  const exports = {};
  const noUi = () => null;
  let attempts = 0;
  vm.runInNewContext(compile("../src/features/admin/pages/OrdersPage.tsx"), {
    exports,
    window,
    document,
    URLSearchParams,
    require: function resolve(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "lucide-react") return new Proxy({}, { get: () => noUi });
      if (name === "react-router-dom")
        return {
          useNavigate: () => noUi,
          useSearchParams: () => React.useState(() => new URLSearchParams()),
        };
      if (name === "react-hot-toast")
        return { __esModule: true, default: { success() {}, error() {} } };
      if (name.endsWith("staffWorkflow")) return { useStaffWorkflow: () => ({ timeZone: "UTC" }) };
      if (name.endsWith("useOrderHistory")) {
        const hooks = {};
        vm.runInNewContext(compile("../src/features/admin/lib/useOrderHistory.ts"), {
          exports: hooks,
          window,
          require: resolve,
        });
        return hooks;
      }
      if (name.endsWith("orderList")) {
        const exports = {};
        vm.runInNewContext(compile("../src/features/admin/lib/orderList.ts"), {
          exports,
          require: resolve,
        });
        return exports;
      }
      if (name.endsWith("orderSessions") || name.endsWith("shopDay")) {
        const helpers = {};
        vm.runInNewContext(compile("../src/features/admin/lib/" + name.split("/").pop() + ".ts"), {
          exports: helpers,
          require: () => ({ paymentGroupKey: (row) => row.id }),
        });
        return helpers;
      }
      if (name.endsWith("kitchenRouting")) {
        const routing = {};
        vm.runInNewContext(compile("../src/features/admin/lib/kitchenRouting.ts"), {
          exports: routing,
        });
        return routing;
      }
      if (name.endsWith("paymentReceipt")) return { queuePaymentReceipt: assert.fail };
      if (name.endsWith("orderApi"))
        return {
          listOrders: async ({ shopDay, status, paymentStatus }) => {
            if (!shopDay) {
              assert.equal(status, "OPEN");
              assert.equal(paymentStatus, "UNPAID");
              return [{ ...source, splitBillId: "split", splitTenders: [{ amount: 3.75 }] }];
            }
            assert.match(shopDay, /^\d{4}-\d{2}-\d{2}$/);
            if (++attempts === 1) throw Error("Orders offline");
            return [source];
          },
        };
      if (name.endsWith("paymentApi"))
        return { confirmPayment: async () => assert.fail("no payment") };
      if (name.endsWith("printJobApi")) return api;
      if (name.endsWith("KitchenReprintDialog")) return { KitchenReprintDialog: load(api) };
      if (name.endsWith("ReceiptDialog")) return { ReceiptDialog: noUi };
      if (name.endsWith("StripePaymentReview")) return { StripePaymentReview: noUi };
      if (name.endsWith("OrderGroupPaymentDialog")) return { OrderGroupPaymentDialog: noUi };
      if (name.endsWith("orderDisplaySummary")) {
        const exports = {};
        vm.runInNewContext(compile("../src/features/admin/lib/orderDisplaySummary.ts"), {
          exports,
        });
        return exports;
      }
      if (name.endsWith("kitchenReprintIntent")) return { KitchenReprintIntents };
      if (name.endsWith("authStore"))
        return { useAuthStore: (select) => select({ user: { id: "synthetic-staff" } }) };
      if (name.endsWith("settingsApi"))
        return { getShopSettings: async () => ({ name: "Synthetic shop" }) };
      if (name.endsWith("LanguageContext")) return { useLanguage: () => ({ language: "EN" }) };
      if (name.endsWith("format")) return { formatCurrency: String, formatTime: String };
      if (name.endsWith("errors")) return { getErrorMessage: (error) => error.message };
      if (name.endsWith("printerSettings"))
        return { getPrinterSettings: () => ({ paperSize: "80mm", kitchenLanguage: "EN" }) };
      if (name.endsWith("nativeKitchenPrintService"))
        return { isNativeKitchenPrintServiceAvailable: () => false };
      if (name.endsWith("socket"))
        return { createAppSocket: () => ({ on() {}, connect() {} }), destroyAppSocket() {} };
      if (name.endsWith("paymentSocket")) return { applyPaymentConfirmation: (orders) => orders };
      if (name.includes("/shared/ui/")) return new Proxy({}, { get: () => noUi });
      throw Error(`Unexpected page dependency ${name}`);
    },
  });
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  try {
    await React.act(async () => root.render(React.createElement(exports.OrdersPage)));
    assert.match(element.textContent, /Orders offline/);
    assert.doesNotMatch(element.textContent, /Sample data/);
    await React.act(async () => button(element, "Retry").click());
    assert.match(element.textContent, /Open orders on this day/);
    assert.match(element.textContent, /Review full bill/);
    await React.act(async () => button(element, "View all open bills").click());
    assert.match(element.textContent, /Amount due6\.25/);
    await React.act(async () => button(element, "Back to daily history").click());
    assert.match(element.textContent, /Open orders on this day/);
    assert(
      !element.querySelector('[role="dialog"]'),
      element.querySelector('[role="alert"]')?.textContent || "Dialog should be closed",
    );
    await React.act(async () => button(element, "Reprint").click());
    assert(element.querySelector('[role="dialog"]'));
    assert(element.textContent.includes("Review kitchen reprint — Table 2"));
    assert(element.textContent.includes(source.orderNumber));
    assert.deepEqual(previews, [[source.id]]);
    assert.equal(sends.length, 0);
    assert.equal(button(element, "Confirm kitchen reprint").disabled, true);
    await confirmItems(element);
    await React.act(async () => button(element, "Confirm kitchen reprint").click());
    assert.equal(sends.length, 1);
    assert.equal(sends[0].confirmed, true);
    assert.equal(sends[0].reason, undefined);
    assert(sends[0].intentId);
    assert(sends[0].previewToken);
    assert(
      !element.querySelector('[role="dialog"]'),
      element.querySelector('[role="alert"]')?.textContent || "Dialog should be closed",
    );
  } finally {
    await React.act(async () => root.unmount());
    element.remove();
  }
});

test("failed preview remains visible inside the dialog and cannot submit a print", async () => {
  const ui = await mount({
    previewKitchenReprint: async () => {
      throw Error("Simulated preview unavailable");
    },
    submitKitchenReprint: async () => assert.fail("Failed review cannot send a print"),
  });
  try {
    assert(ui.element.querySelector('[role="dialog"]'));
    assert.equal(
      ui.element.querySelector('[role="alert"]').textContent,
      "Simulated preview unavailable",
    );
    assert.equal(button(ui.element, "Confirm kitchen reprint").disabled, true);
  } finally {
    await ui.close();
  }
});
