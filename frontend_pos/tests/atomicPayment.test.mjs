import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

const loadPaymentApi = (patch, get = assert.fail) => {
  const exports = {};
  vm.runInNewContext(compile("../src/api/paymentApi.ts"), {
    exports,
    require: (name) => {
      if (name.endsWith("client")) return { api: { patch, get } };
      if (name === "axios") return { isAxiosError: (error) => error?.isAxiosError === true };
      throw Error(`Unexpected dependency ${name}`);
    },
  });
  return exports;
};

test("group payment sends one request containing the reviewed order IDs and tender", async () => {
  const calls = [];
  const api = loadPaymentApi(async (url, payload) => {
    calls.push({ url, payload });
    return { data: { data: { orderIds: payload.orderIds, orders: [] } } };
  });

  const result = await api.confirmOrderGroupPayment(["order-a", "order-b"], {
    paymentMethod: "CASH",
    receivedAmount: 100,
    expectedTotal: 85,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/v1/payments/confirm");
  assert.deepEqual(Array.from(calls[0].payload.orderIds), ["order-a", "order-b"]);
  assert.equal(calls[0].payload.paymentMethod, "CASH");
  assert.equal(calls[0].payload.receivedAmount, 100);
  assert.equal(calls[0].payload.expectedTotal, 85);
  assert.deepEqual(Array.from(result.orderIds), ["order-a", "order-b"]);
});

test("the dialog refreshes a rejected bill and waits for another explicit confirmation", async () => {
  const dom = new JSDOM("<html><body><div id='root'></div></body></html>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const restoreDialogDom = installDialogDom(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = await import("react");
  const jsx = await import("react/jsx-runtime");
  const { createRoot } = await import("react-dom/client");
  const sharedUi = await sharedUiLoader(React, jsx);
  const calls = [];
  let reads = 0;
  let closed = 0;
  const first = { id: "order-a", orderNumber: "ORDER A", grandTotal: 65 };
  const extra = { id: "order-b", orderNumber: "ORDER B", grandTotal: 30.5 };
  const conflict = { isAxiosError: true, response: { data: { code: "PAYMENT_GROUP_CHANGED" } } };
  const paymentApi = loadPaymentApi(
    async (_url, body) => {
      calls.push({
        ids: Array.from(body.orderIds),
        total: body.expectedTotal,
        cash: body.receivedAmount,
      });
      if (calls.length === 1) throw conflict;
      return { data: { data: { orderIds: body.orderIds } } };
    },
    async () => {
      reads += 1;
      if (reads === 2) throw new Error("Temporary network failure");
      return {
        data: {
          data:
            reads === 1
              ? { orders: [first], totalAmount: 65 }
              : { orders: [first, extra], totalAmount: 95.5 },
        },
      };
    },
  );
  const load = (path, modules = {}) => {
    const exports = {};
    vm.runInNewContext(compile(path), {
      exports,
      AbortController,
      require(name) {
        if (/^\.\/(Button|Fields|FormField|DialogFrame)$/.test(name)) return sharedUi(name);
        if (name.endsWith("/demo/context")) return { useDemoRuntime: () => ({ demoMode: false }) };
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return jsx;
        if (name === "lucide-react") return { X: () => null };
        if (Object.hasOwn(modules, name)) return modules[name];
        throw new Error(`Unexpected dependency ${name}`);
      },
    });
    return exports;
  };
  const shared = load("../src/shared/ui/PaymentMethodDialog.tsx");
  const { OrderGroupPaymentDialog } = load(
    "../src/features/admin/components/OrderGroupPaymentDialog.tsx",
    {
      "../../../api/paymentApi": paymentApi,
      "../../../shared/ui/PaymentMethodDialog": shared,
      "../../../utils/errors": { getErrorMessage: (error) => error.message },
      "react-hot-toast": { default: { error: assert.fail } },
    },
  );
  const root = createRoot(document.getElementById("root"));
  const element = document.body;
  const button = (label) =>
    [...element.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
  const click = (label) =>
    React.act(async () => {
      button(label).click();
    });
  try {
    await React.act(async () =>
      root.render(
        React.createElement(OrderGroupPaymentDialog, {
          anchorOrderId: first.id,
          title: "Pay Table 5",
          onClose: () => {
            closed += 1;
          },
          onPaid: async (result, orders) => {
            assert.deepEqual(Array.from(result.orderIds), [first.id, extra.id]);
            assert.deepEqual(orders, [first, extra]);
          },
        }),
      ),
    );
    assert.match(element.textContent, /THB\s*65/);
    await click("Cash");
    await click("Confirm Cash");
    assert.equal(calls.length, 1);
    assert.match(element.textContent, /Could not refresh unpaid orders/);
    assert.equal(button("Confirm Cash"), undefined);
    assert.equal(button("QR / PromptPay"), undefined);

    await click("Refresh unpaid orders");
    assert.match(element.textContent, /Review the updated orders and total/);
    assert.match(element.textContent, /ORDER B/);
    assert.match(element.textContent, /THB\s*95\.5/);
    assert.equal(button("Confirm Cash"), undefined);
    assert.equal(calls.length, 1);
    await click("Cash");
    await click("Confirm Cash");
    assert.deepEqual(calls, [
      { ids: [first.id], total: 65, cash: 65 },
      { ids: [first.id, extra.id], total: 95.5, cash: 96 },
    ]);
    assert.equal(closed, 1);
  } finally {
    await React.act(async () => root.unmount());
    await new Promise((done) => setTimeout(done, 10));
    restoreDialogDom();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test("payment review uses the complete group endpoint and recognizes refreshable conflicts", async () => {
  const snapshot = { orders: [{ id: "order-a" }, { id: "order-b" }], totalAmount: 85 };
  const signal = new AbortController().signal;
  const api = loadPaymentApi(assert.fail, async (url, options) => {
    assert.equal(url, "/api/v1/payments/order-a/review");
    assert.equal(options.signal, signal);
    return { data: { data: snapshot } };
  });
  assert.equal(await api.getOrderGroupPaymentReview("order-a", signal), snapshot);
  const error = (code) => ({ isAxiosError: true, response: { data: { code } } });
  assert.equal(api.paymentReviewIsStale(error("PAYMENT_GROUP_CHANGED")), true);
  assert.equal(api.paymentReviewIsStale(error("PAYMENT_ALREADY_PROCESSED")), true);
  assert.equal(api.paymentReviewIsStale(error("PAYMENT_ORDER_NOT_FOUND")), true);
  assert.equal(api.paymentReviewIsStale(error("MIXED_PAYMENT_GROUP")), false);
  assert.equal(api.paymentReviewIsStale(new Error("Offline")), false);
});

test("staff display keeps paid totals and recorded methods separate from amounts due", () => {
  const exports = {};
  vm.runInNewContext(compile("../src/features/admin/lib/orderDisplaySummary.ts"), { exports });
  const { getOrderDisplaySummary, formatOrderPaymentMethod } = exports;
  const paid = [
    { grandTotal: 210, subtotal: 200, deliveryFee: 10, paymentMethod: "CASH", receivedAmount: 300 },
    { grandTotal: 90, subtotal: 90, paymentMethod: "CASH", items: [{ status: "CANCELLED" }, {}] },
  ];
  const due = [{ grandTotal: 25, subtotal: 25 }];
  const onlyPaid = getOrderDisplaySummary([], paid);
  assert.equal(onlyPaid.paid.total, 300);
  assert.equal(onlyPaid.paid.subtotal, 290);
  assert.equal(onlyPaid.paid.deliveryFee, 10);
  assert.equal(onlyPaid.paid.itemCount, 1);
  assert.equal(onlyPaid.paymentMethod, "Cash");
  assert.equal(onlyPaid.showAmountDue, false);

  const mixed = getOrderDisplaySummary(due, paid);
  assert.equal(mixed.paid.total, 300);
  assert.equal(mixed.due.total, 25);
  assert.equal(mixed.showAmountDue, true);
  assert.equal(getOrderDisplaySummary(due, []).paymentMethod, undefined);
  assert.equal(getOrderDisplaySummary([], [{ grandTotal: 0, totalAmount: 50 }]).paid.total, 0);
  assert.equal(getOrderDisplaySummary([], [{ ...paid[0], status: "CANCELLED" }]).paid.total, 0);
  assert.equal(
    getOrderDisplaySummary([], [paid[0], { ...paid[1], paymentMethod: "PROMPTPAY" }]).paymentMethod,
    "See order methods",
  );
  assert.equal(formatOrderPaymentMethod("PROMPTPAY"), "QR / PromptPay");
  assert.equal(formatOrderPaymentMethod(null), "Method not recorded");
});
