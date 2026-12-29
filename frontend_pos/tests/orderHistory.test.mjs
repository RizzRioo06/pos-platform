import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<div id='test'></div>", { url: "http://localhost" });
globalThis.window = dom.window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { createRoot } = await import("react-dom/client");

function load(name, modules = {}) {
  const file = new URL("../src/" + name + ".ts", import.meta.url);
  const exports = {};
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    window,
    require: (id) => {
      const key = id.split("/").pop();
      if (!(key in modules)) throw Error(id);
      return modules[key];
    },
  });
  return exports;
}
const lib = "features/admin/lib/";
const paymentReceipt = load(lib + "paymentReceipt", { printJobApi: {}, printerSettings: {} });
const sessions = load(lib + "orderSessions", { paymentReceipt });
const day = load(lib + "shopDay");
const summary = load(lib + "orderDisplaySummary");
const row = {
  id: "one",
  tableNumber: "07",
  tableId: null,
  orderType: "DINE_IN",
  status: "OPEN",
  paymentStatus: "UNPAID",
  createdAt: "2026-01-01T17:30:00Z",
  grandTotal: 50,
};
const groups = (orders) => Object.values(sessions.groupOrdersByTable(orders, true));

test("labels never join legacy bills or become table IDs", () => {
  for (const tableNumber of ["07", null, "__proto__"]) {
    const first = { ...row, tableNumber };
    const result = groups([first, { ...first, id: "two" }]);
    assert.equal(result.length, 2);
    assert.equal(result[0].reprintScope, tableNumber || "walk-in");
    assert.equal(
      sessions.buildOrderDetailPath(result[0], first),
      "/admin/order-detail?orderId=one",
    );
  }
  const legacy = { ...row, orderType: "DELIVERY" };
  assert.equal(
    sessions.buildOrderDetailPath(groups([legacy])[0], legacy),
    "/admin/order-detail?orderId=one",
  );
});

test("tables, delivery, counter and completed receipts have independent identifiers", () => {
  const table = { ...row, tableId: "same" };
  const delivery = { ...row, id: "d", orderType: "DELIVERY", deliverySessionId: "same" };
  const counter = { ...row, id: "same", orderType: "TAKEAWAY" };
  const paid = { ...table, id: "p", paymentStatus: "PAID", paymentId: "same" };
  const result = groups([
    table,
    { ...table, id: "b" },
    delivery,
    { ...delivery, id: "e" },
    counter,
    { ...counter, id: "c" },
    paid,
    { ...paid, id: "q" },
  ]);
  assert.deepEqual(
    result.map((g) => g.orders.length),
    [2, 2, 1, 1, 2],
  );
  assert.equal(result[0].reprintScope, "same");
  assert.match(sessions.buildOrderDetailPath(result[0], table), /tableId=same$/);
  assert.match(sessions.buildOrderDetailPath(result[1], delivery), /deliverySessionId=same$/);
  assert.match(sessions.buildOrderDetailPath(result[4], paid), /orderIds=p%2Cq$/);
});

test("a day subset never deducts a share from another day's orders", () => {
  for (const group of [{ tableId: "t" }, { orderType: "DELIVERY", deliverySessionId: "d" }]) {
    const original = { ...row, ...group, splitBillId: "s", splitTenders: [{ amount: "75.00" }] };
    const previous = { ...original, id: "p", grandTotal: 100, splitTenders: [] };
    const { history } = summary.getOrderDisplaySummary([original], []);
    assert.equal(history.amount, 50);
    assert.equal(history.label, "Open orders on this day");
    assert.equal(summary.getOrderDisplaySummary([previous, original], []).due.total, 75);
  }
  const counter = {
    ...row,
    orderType: "TAKEAWAY",
    splitBillId: "s",
    splitTenders: [{ amount: "15" }],
  };
  assert.equal(summary.getOrderDisplaySummary([counter], []).history.amount, 35);
});

test("shop dates stay independent of the workstation across midnight, year and DST changes", () => {
  assert.equal(day.shopDate(new Date(row.createdAt), "Asia/Bangkok"), "2026-01-02");
  assert.equal(day.shopDate(new Date(row.createdAt), "America/Los_Angeles"), "2026-01-01");
  assert.equal(day.shiftDateValue("2026-01-01", -1), "2025-12-31");
  assert.equal(day.shiftDateValue("2026-03-08", 1), "2026-03-09");
  assert.equal(day.shiftDateValue("2026-11-01", 1), "2026-11-02");
});

test("live events survive paging, duplicates, failed loads and superseded requests", async () => {
  const requests = [];
  const handlers = {};
  const { useOrderHistory } = load(lib + "useOrderHistory", {
    react: React,
    "react-hot-toast": { __esModule: true, default: { success() {}, error() {} } },
    socket: {
      createAppSocket: () => ({
        on: (key, fn) => {
          handlers[key] = fn;
        },
        connect() {},
      }),
      destroyAppSocket() {},
    },
    errors: { getErrorMessage: (e) => e.message },
    paymentSocket: load("lib/paymentSocket"),
    orderSessions: sessions,
    shopDay: day,
    orderApi: {
      listOrders: (params) =>
        new Promise((resolve, reject) => requests.push({ params, resolve, reject })),
    },
  });
  let result;
  function Screen({ date, allOpen }) {
    result = useOrderHistory(date, "Asia/Bangkok", allOpen);
    return null;
  }
  const root = createRoot(document.getElementById("test"));
  const render = (date, allOpen = false) =>
    React.act(async () => root.render(React.createElement(Screen, { date, allOpen })));
  try {
    await render("2026-01-02");
    assert.equal(requests[0].params.shopDay, "2026-01-02");
    await React.act(async () => {
      handlers["order-created"](row);
      handlers["order-created"]({ ...row, id: "two" });
      handlers["order-created"]({ ...row, id: "outside", createdAt: "2026-01-01T14:00:00Z" });
      handlers["payment-confirmed"]({ orderIds: ["one"] });
      requests[0].resolve([row]);
    });
    await React.act(async () => {
      handlers["order-created"](row);
      handlers["order-updated"](row);
      handlers["order-created"]({ ...row, id: "two" });
    });
    assert.deepEqual(
      Array.from(result.orders, (o) => o.id),
      ["two", "one"],
    );
    assert.equal(result.orders[1].paymentStatus, "PAID");
    await render("2026-01-03");
    await render("2026-01-04");
    await React.act(async () => requests[2].reject(Error("Offline")));
    assert.equal(result.loadError, "Offline");
    await React.act(async () => {
      void result.loadOrders();
    });
    await React.act(async () => requests[3].resolve([]));
    await React.act(async () => requests[1].resolve([row]));
    assert.equal(result.orders.length, 0);
    assert.equal(result.loadError, "");
    assert.equal(result.loading, false);
    await render("2026-01-04", true);
    assert.deepEqual(
      { ...requests[4].params },
      { status: "OPEN", paymentStatus: "UNPAID", limit: 200 },
    );
    await React.act(async () => {
      handlers["order-created"]({ ...row, id: "older", createdAt: "2025-12-30T14:00:00Z" });
      requests[4].resolve([row]);
    });
    assert.deepEqual(
      Array.from(result.orders, (o) => o.id),
      ["older", "one"],
    );
    await React.act(async () => handlers["payment-confirmed"]({ orderIds: ["one"] }));
    await React.act(async () => {
      handlers["order-updated"]({ ...row, id: "reopened" });
      handlers["order-updated"](row);
    });
    assert.deepEqual(
      Array.from(result.orders.filter(sessions.isPayableOrder), (o) => o.id),
      ["reopened", "older"],
    );
    await React.act(async () => handlers.connect());
    assert.equal(requests.length, 5);
    await React.act(async () => {
      handlers.disconnect();
      handlers.connect_error();
      handlers.connect();
    });
    assert.equal(requests.length, 6);
    assert.equal(requests[5].params.paymentStatus, "UNPAID");
    await React.act(async () => {
      handlers["payment-confirmed"]({ orderIds: ["older"] });
      requests[5].resolve([
        { ...row, id: "older" },
        { ...row, id: "missed" },
      ]);
    });
    assert.deepEqual(
      Array.from(result.orders.filter(sessions.isPayableOrder), (o) => o.id),
      ["missed"],
    );
    await React.act(async () => window.dispatchEvent(new window.Event("online")));
    assert.equal(requests.length, 7);
    await React.act(async () => requests[6].resolve([]));
  } finally {
    await React.act(async () => root.unmount());
  }
});

test("large histories follow cursors, deduplicate overlaps and reject a cycle", async () => {
  for (const count of [201, 1001]) {
    let calls = 0;
    const list = load("api/orderApi", {
      customerProfileApi: {},
      stripeApi: {},
      client: {
        api: {
          get: async (_url, { params }) => {
            calls++;
            const start = Number(params.cursor ?? 0);
            const end = Math.min(start + params.limit, count);
            const rows = Array.from({ length: end - start }, (_, i) => ({
              ...row,
              id: String(start + i),
              tableId: "t",
            }));
            if (start) rows.unshift({ ...row, id: String(start - 1), tableId: "t" });
            return { data: { data: rows, nextCursor: end === count ? null : String(end) } };
          },
        },
      },
    });
    const orders = await list.listOrders({ limit: 200 });
    assert.equal(calls, Math.ceil(count / 200));
    assert.equal(groups(orders)[0].orders.length, count);
  }
  let calls = 0;
  const cycle = load("api/orderApi", {
    stripeApi: {},
    client: {
      api: { get: async () => ({ data: { data: [], nextCursor: ++calls % 2 ? "a" : "b" } }) },
    },
  });
  await assert.rejects(cycle.listOrders(), /did not advance/);
});

test("shop defaults, explicit sections and open bill shortcuts keep service types separate", () => {
  assert.equal(sessions.orderSection(null), "TABLE");
  assert.equal(sessions.orderSection(null, "TAKEAWAY"), "TAKEAWAY");
  assert.equal(sessions.orderSection(null, "DELIVERY"), "ONLINE");
  assert.equal(sessions.orderSection("table", "TAKEAWAY"), "TABLE");
  assert.equal(sessions.orderSection("online", "DINE_IN"), "ONLINE");
  assert.equal(sessions.orderSection("takeaway", "DELIVERY"), "TAKEAWAY");
  const links = sessions.nonTableLinks([
    row,
    { ...row, tableId: "t" },
    { ...row, orderType: "TAKEAWAY" },
    { ...row, orderType: "DELIVERY" },
    { ...row, orderType: "TAKEAWAY", paymentStatus: "PAID" },
    { ...row, orderType: "DELIVERY", status: "CANCELLED" },
  ]);
  assert.deepEqual(
    Array.from(links, (link) => [link.path, link.count]),
    [
      ["/admin/orders?section=takeaway&scope=open", 1],
      ["/admin/orders?section=online&scope=open", 1],
      ["/admin/orders?section=table&scope=open&unassigned=1", 1],
    ],
  );
});

const orderList = load(lib + "orderList", { orderSessions: sessions });

test("name search expires per order while delivery codes stay searchable", () => {
  const now = Date.parse(row.createdAt);
  const delivery = {
    ...row,
    orderType: "DELIVERY",
    deliverySessionId: "run-1",
    customerName: "Former",
    orderNumber: "AA-1",
  };
  const grouped = groups([
    delivery,
    {
      ...delivery,
      id: "new",
      createdAt: new Date(now + 600000).toISOString(),
      customerName: "Current",
      orderNumber: "AA-2",
    },
  ]);
  const search = (term, time) => orderList.searchOrderSessions(grouped, term, now + time).length;
  assert.equal(search(" FORMER ", 900000), 1);
  assert.equal(search("former", 900001), 0);
  assert.equal(search("current", 900001), 1);
  assert.equal(search("aa-1", 2000000), 1);
  assert.equal(search("run-1", 2000000), 1);
});

test("mixed open sections retain unassigned bills and clamp pagination after settlement", () => {
  const counter = Array.from({ length: 151 }, (_, i) => ({
    ...row,
    orderType: "TAKEAWAY",
    id: String(i),
  }));
  const orders = [
    row,
    ...counter,
    { ...row, id: "table", tableId: "t" },
    { ...row, id: "delivery", orderType: "DELIVERY" },
    { ...row, id: "cancel", status: "CANCELLED" },
    { ...row, id: "paid", paymentStatus: "PAID" },
  ];
  const { sections } = orderList.listOrderSections(orders, {
    payment: "unpaid",
    status: "all",
    allOpen: true,
    unassignedOnly: true,
  });
  assert.deepEqual(
    Array.from(sections.TABLE, (s) => s.latestOrderId),
    ["one"],
  );
  assert.equal(sections.ONLINE.length, 1);
  assert.equal(sections.TAKEAWAY.length, 151);
  const end = orderList.orderSessionPage(sections.TAKEAWAY, 11);
  assert.equal(end.visibleSessionStart, 151);
  assert.equal(end.paginatedVisibleOrderGroups.length, 1);
  assert.deepEqual(Array.from(end.paginationPages), [5, 6, 7, 8, 9, 10, 11]);
  const after = orderList.orderSessionPage(sections.TAKEAWAY.slice(0, 150), 11);
  assert.equal(after.safeSessionPage, 10);
  assert.equal(after.visibleSessionEnd, 150);
  const empty = orderList.orderSessionPage([], 2);
  assert.equal(empty.visibleSessionStart, 0);
  assert.equal(empty.visibleSessionEnd, 0);
});

test("table balances recover missed events and coalesce activity while an earlier read is pending", async () => {
  const requests = [],
    handlers = {};
  let result;
  const { useTableOrders } = load(lib + "useOrderHistory", {
    react: React,
    "react-hot-toast": { default: { error: assert.fail } },
    socket: {
      createAppSocket: () => ({
        on: (key, fn) => {
          handlers[key] = fn;
        },
        connect() {},
      }),
      destroyAppSocket() {},
    },
    errors: { getErrorMessage: (e) => e.message },
    paymentSocket: load("lib/paymentSocket"),
    orderSessions: sessions,
    shopDay: day,
    orderApi: {
      listOrders: (params) =>
        new Promise((resolve, reject) => requests.push({ params, resolve, reject })),
    },
  });
  function Screen() {
    result = useTableOrders();
    return null;
  }
  const root = createRoot(document.getElementById("test"));
  const flush = () => React.act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  try {
    await React.act(async () => root.render(React.createElement(Screen)));
    assert.equal(requests[0].params.view, "tableSummary");
    await React.act(async () => requests[0].resolve([row]));
    handlers["order-updated"]();
    handlers["payment-confirmed"]();
    handlers["order-created"]();
    await flush();
    assert.equal(requests.length, 2);
    handlers["order-updated"]();
    handlers["payment-confirmed"]();
    await React.act(async () => requests[1].reject(Error("Offline")));
    assert.equal(result.loadError, "Offline");
    await flush();
    assert.equal(requests.length, 3);
    await React.act(async () => requests[2].resolve([]));
    assert.equal(result.loadError, "");
    assert.equal(result.orders.length, 0);
    handlers.disconnect();
    handlers.connect();
    await flush();
    await React.act(async () => requests[3].resolve([row]));
    assert.equal(result.orders[0].id, row.id);
    handlers["order-created"]();
  } finally {
    await React.act(async () => root.unmount());
  }
  window.dispatchEvent(new window.Event("online"));
  await flush();
  assert.equal(requests.length, 4);
});
