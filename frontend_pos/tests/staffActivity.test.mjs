import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
globalThis.window = dom.window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
after(() => dom.window.close());

function load(file, modules = {}) {
  const exports = {};
  const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    window,
    document,
    AbortController,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "react-router-dom") return { Link: "a" };
      if (name === "lucide-react") return { RefreshCw: () => null };
      if (name.includes("/shared/ui/")) return shared(name);
      if (name.endsWith("/utils/format")) return load("utils/format.ts");
      if (name.endsWith("/utils/errors")) return { getErrorMessage: (error) => error.message };
      if (name.endsWith("/staffActivityApi")) return modules.staffActivityApi;
      if (name === "./client") return { api: modules.api };
      throw Error("Unknown dependency " + name);
    },
  });
  return exports;
}

const customer = "hidden note";
const actor = { id: "33ef3aee-5477-46b1-875c-6dc7666362f5", name: "Casey", role: "ADMIN" };
const other = { id: "eeced406-1f66-482f-8df4-aa48c0c68964", name: "Taylor", role: "WAITER" };
const event = {
  id: "event-id",
  actorId: actor.id,
  entityId: other.id,
  entityType: "User",
  action: "WAITER_CREATED",
  createdAt: "2026-01-02T23:00:00Z",
  details: { note: customer },
};
const result = {
  timeZone: "Asia/Bangkok",
  areas: { User: "Staff accounts", Order: "Orders" },
  accounts: [actor, other],
  events: [event],
  nextCursor: event.id,
};
const act = (action) =>
  React.act(async () => {
    await action();
  });
function click(label) {
  const button = [...document.querySelectorAll("button")].find((entry) =>
    entry.textContent.trim().startsWith(label),
  );
  assert.ok(button, "Expected " + label);
  return act(() => button.click());
}
async function mount(get) {
  const staffActivityApi = load("api/staffActivityApi.ts", { api: { get } });
  const { StaffActivityPage } = load("features/admin/pages/StaffActivityPage.tsx", {
    staffActivityApi,
  });
  const root = createRoot(document.querySelector("main"));
  await act(() => root.render(React.createElement(StaffActivityPage)));
  return () => act(() => root.unmount());
}

test("staff history uses the existing admin boundary", () => {
  const { canAccessAdminPath } = load("routes/adminAccess.ts");
  assert.equal(canAccessAdminPath("ADMIN", "/admin/staff-activity"), true);
  for (const role of ["WAITER", "OTHER", null])
    assert.equal(canAccessAdminPath(role, "/admin/staff-activity"), false);
  assert.equal(canAccessAdminPath("WAITER", "/admin/manual-order"), true);
});

test("shop dates, actor, pagination, empty state and retry retain the intended filters", async () => {
  let fail = false;
  const queries = [];
  const close = await mount(async (url, { params }) => {
    assert.equal(url, "/api/v1/staff-activity");
    queries.push({ ...params });
    if (fail) throw Error("Service offline");
    return { data: { data: params.cursor ? { ...result, events: [], nextCursor: null } : result } };
  });
  try {
    assert.deepEqual(queries, [{}]);
    assert.match(document.querySelector("time").textContent, /03 Jan 2026.*06:00:00/);
    assert.match(document.querySelector("ol").textContent, /Casey.*waiter created.*Taylor/);
    assert.ok(!document.body.textContent.includes(customer));
    await click("Older");
    assert.deepEqual(queries.at(-1), { cursor: event.id });
    assert.match(document.body.textContent, /No recorded activity/);
    await click("Taylor");
    assert.deepEqual(queries.at(-1), { actorId: other.id });
    fail = true;
    await click("Refresh");
    assert.match(document.querySelector('[role="alert"]').textContent, /Service offline/);
    assert.equal(document.querySelector("ol"), null);
    fail = false;
    await click("Retry");
    assert.deepEqual(queries.at(-1), { actorId: other.id });
    await click("Clear");
    assert.deepEqual(queries.at(-1), {});
  } finally {
    await close();
  }
});

test("a late response cannot replace a more recent staff selection", async () => {
  let release, previousSignal;
  const close = await mount(async (_, { params, signal }) => {
    if (params.actorId) {
      previousSignal = signal;
      return new Promise((resolve) => {
        release = resolve;
      });
    }
    return { data: { data: result } };
  });
  try {
    await click("Taylor");
    await click("Clear");
    assert.equal(previousSignal.aborted, true);
    await act(() => release({ data: { data: { ...result, events: [] } } }));
    assert.match(document.querySelector("ol").textContent, /waiter created/);
  } finally {
    await close();
  }
});

test("area and shop dates are applied together and invalid ranges block submission", async () => {
  const calls = [];
  const order = {
    ...event,
    entityType: "Order",
    action: "CREATED",
    actorId: null,
    entityId: "order-id",
  };
  const close = await mount(async (_, { params }) => {
    calls.push({ ...params });
    return { data: { data: { ...result, events: [order] } } };
  });
  function change(control, value) {
    return act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value").set.call(
        control,
        value,
      );
      control.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
  }
  try {
    const [person, area] = document.querySelectorAll("select");
    const [start, end] = document.querySelectorAll('input[type="date"]');
    await change(person, "unattributed");
    await change(area, "Order");
    await change(start, "2026-02-01");
    await change(end, "2026-01-01");
    await click("Apply filters");
    assert.equal(calls.length, 1);
    assert.ok(document.querySelector('[role="alert"]'));
    await change(end, "2026-02-01");
    await click("Apply filters");
    assert.deepEqual(calls.at(-1), {
      actorId: "unattributed",
      area: "Order",
      start: "2026-02-01",
      end: "2026-02-01",
    });
    assert.match(document.querySelector("ol").textContent, /Unattributed/);
    assert.equal(
      document.querySelector("ol a").getAttribute("to"),
      "/admin/order-detail?orderId=order-id",
    );
  } finally {
    await close();
  }
});

test("shift events link to their precise drawer record", async () => {
  const shift = { ...event, entityType: "CashShift", entityId: "shift-id", action: "CLOSED" };
  const close = await mount(async () => ({ data: { data: { ...result, events: [shift] } } }));
  try {
    assert.equal(
      document.querySelector("ol a").getAttribute("to"),
      "/admin/cash-shifts?shiftId=shift-id",
    );
  } finally {
    await close();
  }
});

test("adjustments show the reason and price change without exposing raw details", async () => {
  const change = {
    ...event,
    entityType: "Order",
    action: "DISCOUNT_APPLIED",
    adjustment: { reason: "Lunch offer", from: "45.50", to: "41.00" },
  };
  const close = await mount(async () => ({ data: { data: { ...result, events: [change] } } }));
  try {
    assert.match(document.querySelector("ol").textContent, /Lunch offer.*45\.5.*41/);
    assert.ok(!document.body.textContent.includes(customer));
  } finally {
    await close();
  }
});
