import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<main></main>", { url: "https://shop.example.test" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const shared = await sharedUiLoader(React, jsx);
after(async () => {
  // The dialog focus scope dispatches its unmount event in the next task.
  await new Promise((done) => setTimeout(done, 10));
  restore();
  dom.window.close();
});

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
    URLSearchParams,
    crypto: globalThis.crypto,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "axios")
        return { __esModule: true, default: { isAxiosError: (e) => !!e.response } };
      if (name.includes("/shared/ui/")) return shared(name);
      const key = name.split("/").at(-1);
      if (Object.hasOwn(modules, key)) return modules[key];
      throw Error("Unknown import " + name);
    },
  });
  return exports;
}
const flush = (fn) =>
  React.act(async () => {
    await fn();
  });
const field = (id) => document.getElementById(id);
const button = (text) =>
  [...document.querySelectorAll("button")].find((element) => element.textContent.trim() === text);
function fill(id, value) {
  return flush(() => {
    const node = field(id);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, value);
    node.dispatchEvent(
      new window.Event(node.tagName === "SELECT" ? "change" : "input", { bubbles: true }),
    );
  });
}
async function mount(type, post) {
  const cashShiftApi = load("api/cashShiftApi.ts", { client: { api: { post } } });
  const { DrawerActionDialog } = load("features/admin/components/DrawerActionDialog.tsx", {
    amounts: load("shared/amounts.ts"),
    format: load("utils/format.ts"),
    cashShiftApi,
    errors: { getErrorMessage: (error) => error.message },
  });
  const root = createRoot(document.querySelector("main"));
  const results = [];
  await flush(() =>
    root.render(
      React.createElement(DrawerActionDialog, {
        type,
        shift: type === "open" ? null : { id: "current", revision: 7, expectedCash: 95.5 },
        onCancel: () => results.push("cancel"),
        onRefresh: () => results.push("refresh"),
        onSaved: () => results.push("saved"),
      }),
    ),
  );
  return { results, close: () => flush(() => root.unmount()) };
}
test("cash-in needs a reason and retries an uncertain response using the original request", async () => {
  const writes = [];
  const view = await mount("movement", async (path, body) => {
    writes.push({ path, body: { ...body } });
    if (writes.length === 1) throw Error("offline");
  });
  try {
    await fill("drawer-amount", "11.50");
    assert.equal(button("Record movement").disabled, true);
    await fill("drawer-reason", " Extra coins ");
    await flush(() => button("Record movement").click());
    assert.equal(field("drawer-amount").matches(":disabled"), true);
    await flush(() => button("Retry same request").click());
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0], writes[1]);
    assert.equal(writes[0].path, "/api/v1/cash-shifts/current/movements");
    assert.equal(writes[0].body.revision, 7);
    assert.equal(writes[0].body.reason, "Extra coins");
    assert.match(writes[0].body.requestId, /^[0-9a-f]{32}$/);
    assert.deepEqual(view.results, ["saved"]);
  } finally {
    await view.close();
  }
});
test("closing shows a short count, sends only count and revision and blocks stale confirmation", async () => {
  const writes = [];
  const view = await mount("close", async (path, body) => {
    writes.push({ path, body: { ...body } });
    throw { response: { status: 409 }, message: "Drawer changed" };
  });
  try {
    assert.ok(button("Confirm close").disabled);
    await fill("drawer-amount", "95.40");
    assert.match(document.body.textContent, /Short by .*0\.1/);
    await flush(() => button("Confirm close").click());
    assert.deepEqual(writes, [
      { path: "/api/v1/cash-shifts/current/close", body: { countedCash: 95.4, revision: 7 } },
    ]);
    assert.equal(button("Confirm close"), undefined);
    await flush(() => button("Refresh drawer").click());
    assert.deepEqual(view.results, ["refresh"]);
  } finally {
    await view.close();
  }
});
test("manual payouts reject zero and overdraw and keep refund distinct from cash out", async () => {
  const writes = [];
  const view = await mount("movement", async (_, body) => writes.push(body));
  try {
    await fill("movement-kind", "CASH_REFUND");
    assert.match(document.body.textContent, /Split cash refunds are already recorded/);
    await fill("drawer-reason", "Return 123");
    for (const amount of ["0", "1.005", "95.51", "-1", "1e1"]) {
      await fill("drawer-amount", amount);
      assert.ok(button("Record movement").disabled);
    }
    await fill("drawer-amount", "95.50");
    await flush(() => button("Record movement").click());
    assert.equal(writes[0].kind, "CASH_REFUND");
    assert.equal(writes[0].amount, 95.5);
  } finally {
    await view.close();
  }
});
test("opening requires an explicit amount and accepts a zero float", async () => {
  const writes = [];
  const view = await mount("open", async (path, body) => writes.push({ path, body }));
  try {
    assert.ok(button("Open shift").disabled);
    await fill("drawer-amount", "0");
    await flush(() => button("Open shift").click());
    assert.equal(writes[0].path, "/api/v1/cash-shifts");
    assert.equal(writes[0].body.openingFloat, 0);
    assert.deepEqual(Object.keys(writes[0].body).sort(), ["openingFloat", "requestId"]);
  } finally {
    await view.close();
  }
});

test("retry preserves the read-only shift and page until the admin explicitly returns to the current drawer", async () => {
  const router = await import("react-router-dom");
  const calls = [];
  const row = {
    id: "old",
    openingFloat: 10,
    countedCash: 25,
    expectedCash: 26,
    cashSales: 16,
    promptPay: 100,
    cashIn: 0,
    cashOut: 0,
    cashRefunds: 0,
    revision: 2,
    variance: -1,
    openedAt: "2026-01-01T06:00:00Z",
    closedAt: "2026-01-01T14:00:00Z",
    closedBy: "Lee",
    openedBy: "Sam",
  };
  const cashShiftApi = load("api/cashShiftApi.ts", {
    client: {
      api: {
        get: async (_, { params }) => {
          calls.push({ ...params });
          if (calls.length === 1) throw Error("Lost connection");
          return {
            data: {
              data: {
                shift: params.shiftId ? row : null,
                history: [row],
                movements: [],
                timeZone: "Asia/Bangkok",
              },
            },
          };
        },
      },
    },
  });
  const { default: Page } = load("features/admin/pages/CashShiftsPage.tsx", {
    "react-router-dom": router,
    "lucide-react": { Wallet: () => null, RefreshCw: () => null },
    "react-hot-toast": {},
    DrawerActionDialog: {},
    cashShiftApi,
    errors: { getErrorMessage: (error) => error.message },
    format: load("utils/format.ts"),
  });
  const root = createRoot(document.querySelector("main"));
  try {
    await flush(() =>
      root.render(
        React.createElement(
          router.MemoryRouter,
          { initialEntries: ["/admin/cash-shifts?shiftId=old&before=21&historyCursor=older"] },
          React.createElement(Page),
        ),
      ),
    );
    assert.match(document.body.textContent, /Lost connection/);
    assert.equal(button("Open shift"), undefined);
    assert.ok(button("Back to current drawer"));
    await flush(() => button("Refresh drawer").click());
    const page = { shiftId: "old", before: 21, historyCursor: "older" };
    assert.deepEqual(calls, [page, page]);
    assert.match(document.body.textContent, /Closed shift/);
    assert.equal(button("Record movement"), undefined);
    assert.equal(button("Close shift"), undefined);
    await flush(() => button("Back to current drawer").click());
    assert.ok(button("Open shift"));
    await flush(() => button("Refresh").click());
    assert.deepEqual(calls, [page, page, {}, {}]);
  } finally {
    await flush(() => root.unmount());
  }
});

test("a rejected retry cannot establish whether the first drawer movement succeeded", async () => {
  const writes = [];
  const view = await mount("movement", async (_, body) => {
    writes.push({ ...body });
    if (writes.length === 1) throw Error("timeout");
    throw { response: { status: 429 }, message: "Too many requests" };
  });
  try {
    await fill("drawer-amount", "15");
    await fill("drawer-reason", "Extra coins");
    await flush(() => button("Record movement").click());
    await flush(() => button("Retry same request").click());
    assert.deepEqual(writes[1], writes[0]);
    assert.equal(field("drawer-amount").matches(":disabled"), true);
    assert.match(document.body.textContent, /original save is still unconfirmed/i);
    assert.ok(!button("Record movement") && !button("Retry same request"));
    await flush(() => button("Refresh drawer").click());
    assert.deepEqual(view.results, ["refresh"]);
    assert.equal(writes.length, 2);
  } finally {
    await view.close();
  }
});

test("a first-attempt validation error still lets staff correct the drawer entry", async () => {
  const view = await mount("movement", async () => {
    throw { response: { status: 400 }, message: "Check reference" };
  });
  try {
    await fill("drawer-amount", "15");
    await fill("drawer-reason", "Extra coins");
    await flush(() => button("Record movement").click());
    assert.match(document.body.textContent, /Check reference/);
    assert.equal(field("drawer-reason").matches(":disabled"), false);
    assert.ok(button("Record movement"));
  } finally {
    await view.close();
  }
});
