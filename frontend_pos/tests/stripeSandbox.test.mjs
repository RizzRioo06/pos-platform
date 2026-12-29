import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main/>", {
  url: "https://shop.example.test/customer/order/success/one?checkout=return&attempt=original",
});
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
after(() => {
  restore();
  dom.window.close();
});
const button = (label) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent.includes(label));
function load(path, modules = {}) {
  const exports = {};
  const src = readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const code = ts.transpileModule(src, {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(code, {
    window,
    document,
    URL,
    URLSearchParams,
    crypto: globalThis.crypto,
    exports,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      const key = name.split("/").at(-1);
      if (modules[key]) return modules[key];
      throw Error(name);
    },
  });
  return exports;
}
const view = {
  amount: 12550,
  status: "OPEN",
  active: true,
  payable: true,
  attemptId: "original",
  enabled: true,
  refundable: 0,
  refunded: 0,
};
const helpers = {
  errors: { getErrorMessage: () => "Unable to verify" },
  format: { formatCurrency: (v) => "THB " + v, formatDate: () => "Today", formatTime: () => "Now" },
};
const api = load("api/stripeApi.ts", {
  client: { api: {} },
  runtime: { deployment: { id: "demo" } },
});

test("shared table IDs have no payment controls and a return URL alone never confirms payment", async () => {
  const calls = [];
  const client = {
    sync: async (id, cancel) => {
      calls.push([id, cancel]);
      return cancel ? { ...view, status: "CANCELLED", active: false } : view;
    },
    start: async (amount) => {
      calls.push(amount);
      return { url: null };
    },
    read: async () => ({ ...view, active: false, status: "PAID", payable: false }),
  };
  const { StripeCustomerPayment } = load("features/customer/components/StripeCustomerPayment.tsx", {
    ...helpers,
    stripeApi: { ...api, stripeApi: () => client },
  });
  const root = createRoot(document.querySelector("main"));
  const render = () =>
    React.act(async () =>
      root.render(React.createElement(StripeCustomerPayment, { id: "one", confirmation: true })),
    );
  try {
    await render();
    assert.equal(document.querySelector("main").textContent, "");
    api.rememberCheckout("one", "random-owner");
    await render();
    assert.deepEqual(calls, [["original", false]]);
    assert.match(document.body.textContent, /Checkout open/);
    await React.act(async () => button("Cancel checkout").click());
    assert.match(document.body.textContent, /Checkout cancelled/);
    await React.act(async () => button("Retry payment").click());
    assert.equal(calls.at(-1), 12550);
    assert.match(document.body.textContent, /Paid/);
    assert.equal(button("Pay online"), undefined);
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("refund controls require admin, a confirmed amount and a fresh remaining balance", async () => {
  let admin = false;
  const calls = [];
  const paid = { ...view, status: "PAID", active: false, refundable: 12550, attempts: [] };
  const client = {
    read: async () => paid,
    refund: async (...args) => {
      calls.push(args);
      return { ...paid, refundable: 0, status: "REFUNDED" };
    },
  };
  const { StripeOrderPayment } = load("features/admin/components/StripeOrderPayment.tsx", {
    ...helpers,
    stripeApi: { ...api, stripeApi: () => client },
    authStore: { useAuthStore: () => admin },
    amounts: load("shared/amounts.ts"),
  });
  const root = createRoot(document.querySelector("main"));
  const render = () =>
    React.act(async () =>
      root.render(
        React.createElement(StripeOrderPayment, {
          id: "one",
          status: "PAID",
          onSaved: async () => {},
        }),
      ),
    );
  try {
    await render();
    assert.equal(document.querySelector("details"), null);
    admin = true;
    await render();
    await React.act(async () => {
      document.querySelector("summary").click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await React.act(async () => button("Use full").click());
    assert.equal(button("Issue sandbox").disabled, true);
    await React.act(async () => document.querySelector("input[type=checkbox]").click());
    await React.act(async () => button("Issue sandbox").click());
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].slice(1), [12550, 12550]);
    assert.match(document.body.textContent, /Refunded/);
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("an uncertain checkout blocks another payment until the same attempt is verified", async () => {
  const root = createRoot(document.querySelector("main"));
  api.rememberCheckout("timeout", "owner");
  let reads = 0,
    starts = 0;
  const client = {
    read: async () =>
      ++reads === 1 ? { ...view, status: "UNPAID", active: false, attemptId: null } : view,
    start: async () => {
      starts++;
      throw Error("Connection lost");
    },
    sync: async (id, cancel) => {
      assert.equal(id, "original");
      assert.equal(cancel, false);
      return {
        ...view,
        active: false,
        payable: false,
        paidOnline: true,
        status: "PAID",
        method: "CARD",
      };
    },
  };
  const { StripeCustomerPayment } = load("features/customer/components/StripeCustomerPayment.tsx", {
    ...helpers,
    stripeApi: { ...api, stripeApi: () => client },
  });
  try {
    await React.act(async () =>
      root.render(React.createElement(StripeCustomerPayment, { id: "timeout" })),
    );
    await React.act(async () => button("Pay online").click());
    assert.match(document.body.textContent, /Status unverified/);
    assert.equal(button("Pay online"), undefined);
    await React.act(async () => button("Check status").click());
    assert.match(document.body.textContent, /Paid/);
    assert.match(document.body.textContent, /Card · THB 125.5/);
    assert.equal(starts, 1);
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("staff settlement replaces an unpaid view on browser return without another checkout", async () => {
  api.rememberCheckout("counter", "owner");
  const root = createRoot(document.querySelector("main"));
  let reads = 0;
  const client = {
    read: async () =>
      ++reads === 1
        ? { ...view, status: "UNPAID", active: false, attemptId: null }
        : {
            ...view,
            status: "PAID",
            paidOnline: false,
            active: false,
            payable: false,
            method: "CASH",
          },
  };
  const { StripeCustomerPayment } = load("features/customer/components/StripeCustomerPayment.tsx", {
    ...helpers,
    stripeApi: { ...api, stripeApi: () => client },
  });
  try {
    await React.act(async () =>
      root.render(React.createElement(StripeCustomerPayment, { id: "counter" })),
    );
    assert.ok(button("Pay online"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await React.act(async () => window.dispatchEvent(new window.Event("pageshow")));
    assert.match(document.body.textContent, /Paid to staff/);
    assert.match(document.body.textContent, /Cash · THB 125.5/);
    assert.equal(button("Pay online"), undefined);
  } finally {
    delete document.visibilityState;
    await React.act(async () => root.unmount());
  }
});

test("review stays hidden outside the admin sandbox, loads on demand and reconciles one order", async () => {
  let admin = false,
    enabled = true,
    resolved = false,
    saved = 0;
  const queries = [],
    checks = [];
  const row = { ...view, orderId: "first", orderNumber: "ORD-1", canCheck: true };
  const { StripePaymentReview } = load("features/admin/components/StripePaymentReview.tsx", {
    ...helpers,
    context: { useDemoRuntime: () => ({ demoMode: true, stripeSandbox: enabled }) },
    authStore: { useAuthStore: () => admin },
    "react-router-dom": {
      Link: ({ to, children }) => React.createElement("a", { href: to }, children),
    },
    stripeApi: {
      ...api,
      listStripeReviews: async (params) => {
        queries.push(params);
        return { hasMore: params.page === 1 && !resolved, rows: resolved ? [] : [row] };
      },
      stripeApi: (id, staff) => ({
        check: async (attempt) => {
          checks.push([id, staff, attempt]);
          resolved = true;
          return { ...row, status: "PAID", active: false };
        },
      }),
    },
  });
  const root = createRoot(document.querySelector("main"));
  const render = () =>
    React.act(async () =>
      root.render(
        React.createElement(StripePaymentReview, {
          onSaved: async () => {
            saved++;
          },
        }),
      ),
    );
  try {
    await render();
    assert.equal(button("Payment review"), undefined);
    admin = true;
    enabled = false;
    await render();
    assert.equal(button("Payment review"), undefined);
    enabled = true;
    await render();
    assert.equal(queries.length, 0);
    await React.act(async () => button("Payment review").click());
    assert.equal(queries[0].filter, "unresolved");
    assert.match(document.body.textContent, /Do not collect again/);
    assert.equal(
      document.querySelector("a").getAttribute("href"),
      "/admin/order-detail?orderIds=first",
    );
    await React.act(async () => button("Next").click());
    assert.equal(queries.at(-1).page, 2);
    await React.act(async () => button("Check Stripe").click());
    assert.deepEqual(checks, [["first", true, "original"]]);
    assert.equal(saved, 1);
    assert.equal(queries.at(-1).page, 1);
    assert.match(document.body.textContent, /ORD-1 · Paid/);
    assert.match(document.body.textContent, /No open checkouts/);
    assert.equal(button("Check Stripe"), undefined);
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("refreshing a paid order checks Stripe without retrying an uncertain refund", async () => {
  const calls = [];
  const paid = {
    ...view,
    status: "PAID",
    paidOnline: true,
    active: false,
    refundPending: true,
    attempts: [
      {
        id: "original",
        amount: 12550,
        status: "PAID",
        refunds: [{ id: "lost", status: "requesting", amount: 12550 }],
      },
    ],
  };
  const client = {
    read: async () => paid,
    check: async (id) => {
      calls.push(id);
      return { ...paid, status: "REFUNDED", refundPending: false, attempts: [] };
    },
    refund: () => assert.fail("must never request money on refresh"),
  };
  const { StripeOrderPayment } = load("features/admin/components/StripeOrderPayment.tsx", {
    ...helpers,
    stripeApi: { ...api, stripeApi: () => client },
    authStore: { useAuthStore: () => true },
    amounts: load("shared/amounts.ts"),
  });
  const root = createRoot(document.querySelector("main"));
  try {
    await React.act(async () =>
      root.render(
        React.createElement(StripeOrderPayment, {
          id: "one",
          status: "PAID",
          onSaved: async () => {},
        }),
      ),
    );
    await React.act(async () => {
      document.querySelector("summary").click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.ok(button("Retry same refund"));
    await React.act(async () => button("Refresh payment").click());
    assert.deepEqual(calls, ["original"]);
    assert.equal(button("Retry same refund"), undefined);
    assert.match(document.body.textContent, /Refunded/);
  } finally {
    await React.act(async () => root.unmount());
  }
});
