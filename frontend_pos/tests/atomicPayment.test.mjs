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

const loadPaymentApi = (patch, get = assert.fail, post = assert.fail) => {
  const exports = {};
  vm.runInNewContext(compile("../src/api/paymentApi.ts"), {
    exports,
    crypto: globalThis.crypto,
    require: (name) => {
      if (name.endsWith("client")) return { api: { patch, get, post } };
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
      if (reads === 3)
        return {
          data: {
            data: {
              orders: [
                first,
                { ...extra, stripePayments: [{ activeOrderId: "order-b", status: "OPEN" }] },
              ],
              totalAmount: 95.5,
            },
          },
        };
      return {
        data: {
          data:
            reads === 1
              ? { orders: [first], totalAmount: 65 }
              : {
                  orders: [first, extra],
                  totalAmount: 95.5,
                  checkoutRules: {
                    acceptPromptPay: false,
                    acceptCash: true,
                    printReceiptByDefault: false,
                  },
                },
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
  const shared = load("../src/shared/ui/PaymentMethodDialog.tsx", {
    "../amounts": load("../src/shared/amounts.ts"),
    "../../utils/format": load("../src/utils/format.ts"),
  });
  const { OrderGroupPaymentDialog } = load(
    "../src/features/admin/components/OrderGroupPaymentDialog.tsx",
    {
      "../../../api/paymentApi": paymentApi,
      "./DiscountEditor": { DiscountEditor: () => null },
      "./SplitPaymentEditor": { SplitPaymentEditor: () => null },
      "../../../stores/authStore": { useAuthStore: () => false },
      "../../../shared/ui/PaymentMethodDialog": shared,
      "../../../utils/errors": load("../src/utils/errors.ts", {
        axios: { __esModule: true, default: { isAxiosError: (e) => e?.isAxiosError === true } },
      }),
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
    await click("QR / PromptPay");
    assert.equal(calls.length, 0);
    assert.ok(button("Confirm PromptPay received"));
    await click("Cash");
    assert.equal(button("Confirm PromptPay received"), undefined);
    await click("Confirm Cash");
    assert.equal(calls.length, 1);
    assert.match(element.textContent, /Could not refresh unpaid orders/);
    assert.equal(button("Confirm Cash"), undefined);
    assert.equal(button("QR / PromptPay"), undefined);

    await click("Refresh unpaid orders");
    assert.match(element.textContent, /Online checkout is active for ORDER B/);
    assert.equal(button("Cash"), undefined);
    assert.equal(button("QR / PromptPay"), undefined);
    await click("Refresh unpaid orders");
    assert.match(element.textContent, /Review the updated orders and total/);
    assert.equal(button("QR / PromptPay").disabled, true);
    assert.equal(element.querySelector("input[type=checkbox]").checked, false);
    assert.match(element.textContent, /ORDER B/);
    assert.match(element.textContent, /THB\s*95\.5/);
    assert.equal(button("Confirm Cash"), undefined);
    assert.equal(calls.length, 1);
    await click("Cash");
    assert.equal(document.querySelector("#received-cash").value, "96");
    const suggestion = [...document.querySelectorAll("button")].find((entry) =>
      /THB\s*100$/.test(entry.textContent),
    );
    await React.act(async () => suggestion.click());
    assert.equal(document.querySelector("#received-cash").value, "100");
    assert.match(element.textContent, /THB\s*4\.5/);
    await click("Exact amount");
    assert.equal(document.querySelector("#received-cash").value, "95.5");
    assert.equal(calls.length, 1);
    await click("Confirm Cash");
    assert.deepEqual(calls, [
      { ids: [first.id], total: 65, cash: 65 },
      { ids: [first.id, extra.id], total: 95.5, cash: 95.5 },
    ]);
    assert.equal(closed, 1);
    // The response disappears after a write. Simulate an unavailable read,
    // then an older server returning a new group at the same table.
    let writes = 0,
      checks = 0,
      reconcile = 0,
      receipts = 0;
    paymentApi.getOrderGroupPaymentReview = async () => {
      if (checks++ === 0) return { orders: [first], totalAmount: 65 };
      if (checks === 2) throw Error("Disconnected");
      return { orders: [extra], totalAmount: 30.5 };
    };
    paymentApi.confirmOrderGroupPayment = async () => {
      writes++;
      throw { isAxiosError: true, response: { status: 504 } };
    };
    paymentApi.getPayment = async (id) => {
      assert.equal(id, first.id);
      return { ...first, paymentStatus: "PAID" };
    };
    const reopen = (key) =>
      React.act(async () =>
        root.render(
          React.createElement(OrderGroupPaymentDialog, {
            key,
            anchorOrderId: first.id,
            title: "Pay Table 5",
            onClose: () => {},
            onReconcile: () => {
              reconcile++;
            },
            onPaid: async () => {
              receipts++;
            },
          }),
        ),
      );
    await reopen("reconcile");
    await click("Cash");
    await click("Confirm Cash");
    assert.match(element.textContent, /Payment status unknown/);
    assert.equal(button("Cash"), undefined);
    await click("Refresh unpaid orders");
    assert.match(element.textContent, /ORDER A is marked paid/);
    assert.doesNotMatch(element.textContent, /ORDER B/);
    assert.equal(button("Cash"), undefined);
    await click("Cancel");
    assert.equal(reconcile, 1);
    assert.equal(writes, 1);
    assert.equal(receipts, 0);

    paymentApi.getOrderGroupPaymentReview = async () => ({ orders: [first], totalAmount: 65 });
    await reopen("unpaid");
    await click("QR / PromptPay");
    await click("Confirm PromptPay received");
    assert.match(element.textContent, /response was lost/);
    assert.equal(button("Confirm PromptPay received"), undefined);
    assert.equal(writes, 2);
    assert.equal(receipts, 0);
    paymentApi.confirmOrderGroupPayment = async () => ({ orders: [first] });
    await click("Cash");
    await click("Confirm Cash");
    assert.equal(receipts, 1);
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
  assert.equal(api.paymentReviewIsStale(error("CHECKOUT_ACTIVE")), true);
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

test("separate payments in the same minute stay separate, and group receipt keys stay short", async () => {
  const jobs = [];
  const exports = {};
  vm.runInNewContext(compile("../src/features/admin/lib/paymentReceipt.ts"), {
    exports,
    require: (name) => {
      if (name.endsWith("printJobApi")) return { createPrintJob: async (job) => jobs.push(job) };
      if (name.endsWith("printerSettings"))
        return { getPrinterSettings: () => ({ paperSize: "80mm" }) };
      assert.fail(name);
    },
  });
  const { paymentGroupKey, queuePaymentReceipt } = exports;
  const a = { id: "first", tableId: "T1", paidAt: "2026-12-20T10:15:02Z", paymentId: "A" };
  const b = { ...a, id: "second", paidAt: "2026-12-20T10:15:57Z", paymentId: "B" };
  assert.notEqual(paymentGroupKey(a), paymentGroupKey(b));
  assert.notEqual(
    paymentGroupKey({ ...a, paymentId: null }),
    paymentGroupKey({ ...a, id: "legacy", paymentId: null }),
  );
  await assert.rejects(queuePaymentReceipt([a, b], true), /one payment/);
  assert.equal(jobs.length, 0);
  const group = Array.from({ length: 200 }, (_, i) => ({ ...a, id: String(i) }));
  await queuePaymentReceipt(group);
  await queuePaymentReceipt(group.reverse());
  assert.equal(jobs[0].idempotencyKey, jobs[1].idempotencyKey);
  assert(jobs[0].idempotencyKey.length <= 255);
  await queuePaymentReceipt([a], true);
  assert.equal(jobs[2].idempotencyKey, undefined);
});

test("order history requests each remaining page with the same filters and never returns a partial day on failure", async () => {
  const exports = {};
  let fail = false;
  const get = async (_url, { params }) => {
    assert.equal(params.tableId, "table");
    if (!params.cursor) return { data: { data: [{ id: "newer" }], nextCursor: "next" } };
    assert.equal(params.cursor, "next");
    if (fail) throw Error("Disconnected");
    return { data: { data: [{ id: "older" }], nextCursor: null } };
  };
  vm.runInNewContext(compile("../src/api/orderApi.ts"), {
    exports,
    require: () => ({ api: { get } }),
  });
  const result = await exports.listOrders({ tableId: "table" });
  assert.deepEqual(
    Array.from(result, (row) => row.id),
    ["newer", "older"],
  );
  fail = true;
  await assert.rejects(exports.listOrders({ tableId: "table" }), /Disconnected/);
});

test("cash calculations use whole satang, reject invalid amounts and keep suggestions distinct", () => {
  const exports = {};
  vm.runInNewContext(compile("../src/shared/amounts.ts"), { exports });
  const { reviewCash, tenderSuggestions } = exports;
  for (const invalid of [
    "",
    " ",
    "0",
    "NaN",
    "Infinity",
    "1e3",
    "-50",
    "0x40",
    "1.999",
    "100000000",
  ]) {
    assert.equal(reviewCash(invalid, 1).valid, false, invalid);
  }
  assert.equal(reviewCash("0.30", 0.1).change, 0.2);
  assert.equal(reviewCash("50", 50.01).missing, 0.01);
  assert.equal(reviewCash("50", 50.01).valid, false);
  assert.equal(reviewCash("50.01", 50.01).valid, true);
  assert.deepEqual([...tenderSuggestions(95.5)], [100, 500, 1000]);
  assert.deepEqual([...tenderSuggestions(99_999_999.99)], []);
});

test("receipt copies require confirmation and a lost response forces history refresh", async () => {
  const dom = new JSDOM("<main/>");
  const restore = installDialogDom(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = await import("react");
  const jsx = await import("react/jsx-runtime");
  const { createRoot } = await import("react-dom/client");
  const shared = await sharedUiLoader(React, jsx);
  const calls = [];
  const doc = {
    id: "refund-one",
    kind: "retail",
    orderNumber: "ORD-1",
    amount: 1255,
    recordedAt: "2026-12-01",
    activeJobId: null,
    history: [
      {
        id: "previous",
        status: "FAILED",
        isReprint: false,
        printerId: "counter",
        attemptCount: 1,
        createdAt: "2026-12-01",
      },
    ],
  };
  let failNextRead = false;
  const service = {
    getReceiptHistory: async () => {
      if (failNextRead) {
        failNextRead = false;
        throw Error("history offline");
      }
      return { method: "CASH", documents: [structuredClone(doc)] };
    },
    closeStalledReceipt: async (id, jobId) => {
      assert.equal(id, "order");
      assert.equal(jobId, "queued");
      doc.canClose = false;
      doc.activeJobId = null;
      doc.history[0].status = "CANCELLED";
      failNextRead = true;
    },
    requestReceipt: async (id, request) => {
      calls.push([id, request]);
      doc.activeJobId = "queued";
      doc.history.unshift({ ...doc.history[0], id: "queued", status: "QUEUED", isReprint: true });
      if (calls.length > 1) {
        failNextRead = true;
        return { status: "QUEUED" };
      }
      throw Error("response lost");
    },
  };
  const exports = {};
  vm.runInNewContext(compile("../src/features/admin/components/ReceiptDialog.tsx"), {
    exports,
    window,
    document,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.includes("/shared/ui/")) return shared(name);
      if (name.endsWith("printJobApi")) return service;
      if (name.endsWith("paymentApi")) return {};
      if (name.endsWith("/amounts")) return {};
      if (name.endsWith("format"))
        return { formatCurrency: String, formatDate: String, formatTime: () => "" };
      if (name.endsWith("printerSettings"))
        return { getPrinterSettings: () => ({ paperSize: "58mm", receiptLanguage: "MM" }) };
      if (name.endsWith("errors")) return { getErrorMessage: () => "Unavailable" };
      throw Error(name);
    },
  });
  const root = createRoot(document.querySelector("main"));
  const button = (name) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  const click = (name) => React.act(async () => button(name).click());
  try {
    await React.act(async () =>
      root.render(
        React.createElement(exports.ReceiptDialog, { orderId: "order", onClose: () => {} }),
      ),
    );
    assert.match(document.body.textContent, /Retail refund/);
    assert.match(document.body.textContent, /12.55/);
    await click("Retry print");
    await click("Cancel");
    assert.equal(calls.length, 0);
    await click("Retry print");
    await click("Confirm print");
    assert.equal(calls.length, 1);
    assert.deepEqual(
      { ...calls[0][1] },
      {
        documentId: "refund-one",
        previousJobId: "previous",
        paperSize: "58mm",
        receiptLanguage: "MM",
        confirmed: true,
      },
    );
    assert.match(document.body.textContent, /Print status uncertain/);
    assert.equal(button("Retry print"), undefined);
    await click("Refresh history");
    assert.match(document.body.textContent, /QUEUED/);
    assert.equal(button("Print copy"), undefined);
    assert.equal(calls.length, 1);
    doc.canClose = true;
    await click("Refresh history");
    await click("Review stalled job");
    assert.equal(button("Print copy"), undefined);
    await click("Printer checked · Close job");
    assert.equal(calls.length, 1);
    assert.match(document.body.textContent, /No copy was sent/);
    assert.match(document.body.textContent, /History could not be loaded/);
    assert.doesNotMatch(document.body.textContent, /Unable to confirm closure/);
    assert.equal(button("Print copy"), undefined);
    await click("Refresh history");
    await click("Print copy");
    await click("Confirm print");
    assert.match(document.body.textContent, /Receipt request · queued/);
    assert.match(document.body.textContent, /History could not be loaded/);
    assert.doesNotMatch(document.body.textContent, /Print status uncertain/);
    assert.equal(button("Print copy"), undefined);
    await click("Refresh history");
    assert.equal(calls.length, 2);
    assert.match(document.body.textContent, /QUEUED/);
    doc.reversed = true;
    await click("Refresh history");
    assert.match(document.body.textContent, /Refund reversed/);
    assert.equal(button("Print refund receipt"), undefined);
  } finally {
    await React.act(async () => root.unmount());
    await new Promise((done) => setTimeout(done, 10));
    restore();
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test("admins preview a saved offer before applying and tender the new amount", async () => {
  const dom = new JSDOM("<html><body><div id='root'></div></body></html>");
  const restore = installDialogDom(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = await import("react");
  const jsx = await import("react/jsx-runtime");
  const { createRoot } = await import("react-dom/client");
  const ui = await sharedUiLoader(React, jsx);
  const order = {
    id: "order-a",
    orderNumber: "A",
    grandTotal: 50,
    items: [{ id: "item-a", quantity: 2, manualName: "Test", lineTotal: 50 }],
  };
  let preview, saved, paid;
  const paymentApi = {
    getOrderGroupPaymentReview: async () => ({
      orders: [order],
      totalAmount: 50,
      discountVersion: "first",
    }),
    listPromotions: async () => ({
      today: "2026-12-28",
      offers: [
        {
          id: "p",
          name: "Lunch",
          startsOn: "2026-12-28",
          endsOn: "2026-12-29",
          kind: "PERCENT",
          value: 10,
        },
      ],
    }),
    previewDiscount: async (id, input) => {
      assert.equal(id, order.id);
      preview = input;
      return { before: 50, after: 45, discount: 5 };
    },
    applyDiscount: async (id, input) => {
      assert.equal(id, order.id);
      saved = input;
      return {
        orders: [{ ...order, grandTotal: 45, discountAmount: 5 }],
        totalAmount: 45,
        discountVersion: "second",
      };
    },
    confirmOrderGroupPayment: async (ids, input) => {
      paid = input;
      return { orderIds: ids };
    },
  };
  let admin = false;
  const modules = {
    react: React,
    "react/jsx-runtime": jsx,
    "../../../api/paymentApi": paymentApi,
    "../../../stores/authStore": {
      useAuthStore: (select) => select({ user: { role: admin ? "ADMIN" : "WAITER" } }),
    },
    "../../../utils/errors": { getErrorMessage: (e) => e.message, isUncertainWrite: () => true },
    "react-hot-toast": { default: { error: assert.fail } },
    "../../demo/context": { useDemoRuntime: () => ({ demoMode: false }) },
  };
  function load(path) {
    const exports = {};
    vm.runInNewContext(compile("../src/" + path), {
      exports,
      AbortController,
      window,
      require(name) {
        if (name in modules) return modules[name];
        if (/\/(Button|Fields|FormField|DialogFrame)$/.test(name)) return ui(name);
        throw Error("Unexpected import " + name);
      },
    });
    return exports;
  }
  modules["../../utils/format"] = modules["../../../utils/format"] = load("utils/format.ts");
  modules["../amounts"] = load("shared/amounts.ts");
  modules["../../../shared/ui/PaymentMethodDialog"] = load("shared/ui/PaymentMethodDialog.tsx");
  modules["../../../demo/context"] = modules["../../demo/context"];
  modules["../../../shared/amounts"] = modules["../amounts"];
  modules["./ReceiptDialog"] = { ReceiptDialog: () => null };
  modules["./SplitPaymentEditor"] = load("features/admin/components/SplitPaymentEditor.tsx");
  modules["./DiscountEditor"] = load("features/admin/components/DiscountEditor.tsx");
  const { OrderGroupPaymentDialog } = load("features/admin/components/OrderGroupPaymentDialog.tsx");
  const root = createRoot(document.getElementById("root"));
  const render = () =>
    React.act(async () =>
      root.render(
        React.createElement(OrderGroupPaymentDialog, {
          anchorOrderId: order.id,
          title: "Payment",
          onClose: () => {},
          onPaid: async () => {},
        }),
      ),
    );
  const button = (label) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
  const click = (label) => React.act(async () => button(label).click());
  try {
    await render();
    assert.equal(button("Discounts & promotions"), undefined);
    admin = true;
    await render();
    await click("Discounts & promotions");
    assert.equal(button("Cash"), undefined);
    const [scope, choice] = document.querySelectorAll("select");
    await React.act(async () => {
      scope.value = "item-a";
      scope.dispatchEvent(new Event("change", { bubbles: true }));
      choice.value = "p";
      choice.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Preview");
    assert.equal(saved, undefined);
    assert.equal(preview.itemId, "item-a");
    assert.equal(preview.adjustment.promotionId, "p");
    assert.equal(preview.version, "first");
    assert.match(document.body.textContent, /New total.*45/);
    await click("Apply change");
    assert.equal(saved, preview);
    assert.match(document.body.textContent, /Discount included/);
    await click("Cash");
    await click("Confirm Cash");
    assert.equal(paid.expectedTotal, 45);
    assert.equal(paid.receivedAmount, 45);
    const shares = [];
    paymentApi.collectShare = async (id, input) => {
      shares.push(input);
      if (shares.length === 2) return { payment: { paymentMethod: "SPLIT" } };
      paymentApi.getOrderGroupPaymentReview = async () => ({
        orders: [order],
        discountVersion: "third",
        totalAmount: 45,
        split: {
          paid: 22.5,
          remaining: 22.5,
          tenders: [
            {
              id: "share1",
              method: "CASH",
              amount: 22.5,
              received: 22.5,
              itemIds: [],
              people: 2,
              mode: "EQUAL",
              createdAt: new Date().toISOString(),
            },
          ],
        },
      });
      throw Error("Lost response after recording share");
    };
    await click("Split payment");
    const select = document.querySelector("select");
    await React.act(async () => {
      select.value = "EQUAL";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Cash");
    await click("Record ฿22.5 · Collect share");
    assert.equal(shares.length, 1);
    assert.match(document.body.textContent, /response was lost/);
    assert.equal(shares[0].amount, 22.5);
    assert.equal(shares[0].version, "second");
    assert.equal(shares[0].share.people, 2);
    assert.equal(button("Discounts & promotions"), undefined);
    assert.match(document.body.textContent, /Remaining.*22.5/);
    await click("PromptPay");
    assert.ok(button("Record ฿22.5 · Settle bill").disabled);
    await React.act(async () => document.querySelector('input[type="checkbox"]').click());
    await click("Record ฿22.5 · Settle bill");
    assert.equal(shares[1].previousId, "share1");
    assert.equal(shares[1].tender.verified, true);
  } finally {
    await React.act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 10));
    restore();
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test("public updates refresh saved totals and preserve submitted item descriptions", () => {
  const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
  const session = {};
  try {
    vm.runInNewContext(compile("../src/features/customer/customerSessionOrders.ts"), {
      exports: session,
      window: dom.window,
      Event: dom.window.Event,
    });
    session.rememberCustomerSessionOrder(
      { mode: "TAKEAWAY" },
      { id: "o", grandTotal: 30, items: [{ id: "i", quantity: 2, name: "Tea", lineTotal: 30 }] },
    );
    session.updateCustomerSessionOrderStatuses({
      id: "o",
      status: "OPEN",
      grandTotal: "27",
      discountAmount: "3",
      reason: "private",
      items: [{ id: "i", status: "ACTIVE", lineTotal: "27", discountAmount: "3" }],
    });
    for (const order of [
      session.findCustomerSessionOrder("o"),
      session.getSubmittedCustomerOrders()[0],
    ]) {
      assert.equal(order.totalAmount, 27);
      assert.equal(order.discountAmount, "3");
      assert.equal(order.items[0].name, "Tea");
      assert.equal(order.items[0].lineTotal, "27");
      assert.equal(order.reason, undefined);
    }
  } finally {
    dom.window.close();
  }
});

test("partial and final share refunds send baht for both amount and remaining balance", async () => {
  const dom = new JSDOM("<main/>");
  const restore = installDialogDom(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = await import("react");
  const jsx = await import("react/jsx-runtime");
  const { createRoot } = await import("react-dom/client");
  const shared = await sharedUiLoader(React, jsx);
  const calls = [];
  let remaining = 4010;
  let failFinalRead = true;
  const paymentApi = loadPaymentApi(assert.fail, assert.fail, async (url, body) => {
    calls.push({ url, body });
    remaining -= Math.round(body.amount * 100);
    return { data: { data: { refunded: true } } };
  });
  const amounts = {};
  vm.runInNewContext(compile("../src/shared/amounts.ts"), { exports: amounts });
  const exports = {};
  vm.runInNewContext(compile("../src/features/admin/components/ReceiptDialog.tsx"), {
    exports,
    window,
    document,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.includes("/shared/ui/")) return shared(name);
      if (name.endsWith("printJobApi"))
        return {
          getReceiptHistory: async () => {
            if (!remaining && failFinalRead) {
              failFinalRead = false;
              throw new Error("history offline");
            }
            return {
              method: "SPLIT",
              documents: [
                {
                  id: "tender",
                  kind: "share",
                  method: "CASH",
                  history: [],
                  recordedAt: "2026-12-29",
                  amount: 4010,
                  refundable: remaining,
                },
              ],
            };
          },
        };
      if (name.endsWith("paymentApi")) return paymentApi;
      if (name.endsWith("/amounts")) return amounts;
      if (name.endsWith("format"))
        return { formatCurrency: String, formatDate: String, formatTime: String };
      if (name.endsWith("printerSettings"))
        return { getPrinterSettings: () => ({ paperSize: "58mm", receiptLanguage: "EN" }) };
      if (name.endsWith("errors")) return { getErrorMessage: String };
      throw Error(name);
    },
  });
  const root = createRoot(document.querySelector("main"));
  const button = (name) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  const click = (name) => React.act(async () => button(name).click());
  try {
    await React.act(async () =>
      root.render(React.createElement(exports.ReceiptDialog, { orderId: "sale", onClose() {} })),
    );
    for (const [value, balance] of [
      ["10.09", 40.1],
      ["30.01", 30.01],
    ]) {
      await click("Refund this share");
      await React.act(async () => {
        const inputs = document.querySelectorAll("fieldset input");
        for (const [index, text] of [value, "Test"].entries()) {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(
            inputs[index],
            text,
          );
          inputs[index].dispatchEvent(new window.Event("input", { bubbles: true }));
        }
      });
      await React.act(async () =>
        document.querySelector('fieldset input[type="checkbox"]').click(),
      );
      assert.equal(button("Record refund").disabled, false);
      await click("Record refund");
      const { url, body } = calls.at(-1);
      assert.equal(url, "/api/v1/payments/sale/split/return");
      assert.equal(body.amount, Number(value));
      assert.equal(body.expectedRemaining, balance);
      assert.equal(body.tenderId, "tender");
    }
    assert.match(document.body.textContent, /Refund recorded/);
    assert.match(document.body.textContent, /Refresh history before making another refund/);
    assert.doesNotMatch(document.body.textContent, /status uncertain/);
    await click("Refresh history");
    assert.equal(button("Refund this share"), undefined);
    assert.equal(calls.length, 2);
  } finally {
    await React.act(async () => root.unmount());
    await new Promise((done) => setTimeout(done, 10));
    restore();
    dom.window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
