import assert from "node:assert/strict";
import test, { after } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { installDialogDom, sharedUiLoader } from "./helpers/sharedUi.mjs";

const dom = new JSDOM("<html><body></body></html>", { url: "http://localhost" });
const restore = installDialogDom(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react"),
  jsx = await import("react/jsx-runtime");
const { createRoot } = await import("react-dom/client");
const loadUi = await sharedUiLoader(React, jsx);
const h = React.createElement;
const load = (file, dependencies = {}) => {
  const exports = {};
  const source = ts.transpileModule(
    readFileSync(new URL(`../src/features/kitchen/${file}`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  vm.runInNewContext(source, {
    exports,
    window: dom.window,
    document: dom.window.document,
    Date,
    Set,
    require(name) {
      if (name in dependencies) return dependencies[name];
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name === "lucide-react") return new Proxy({}, { get: () => () => null });
      if (name === "react-router-dom")
        return { Link: ({ to, children, ...props }) => h("a", { href: to, ...props }, children) };
      if (name === "react-hot-toast") return { __esModule: true, default: { error() {} } };
      if (name === "../../shared/ui/Button") return loadUi("Button");
      if (name === "../../utils/errors") return { getErrorMessage: (_error, fallback) => fallback };
      if (name === "../../config/runtime") return { deployment: { demoMode: true } };
      if (name.endsWith(".css")) return {};
      throw Error(`Unexpected dependency ${name}`);
    },
  });
  return exports;
};
const display = load("kitchenDisplay.ts");
const kitchenSound = load("kitchenSound.ts");
const sample = () => ({
  id: "ticket-1",
  orderId: "order-1",
  status: "NEW",
  version: 3,
  cancellationPending: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  events: [],
  snapshot: {
    orderNumber: "DEMO-101",
    orderType: "DINE_IN",
    tableNumber: "Table 4",
    orderNote: "No peanuts",
    isDemo: true,
    items: [
      {
        id: "item-1",
        quantity: 2,
        nameEn: "Noodles",
        nameMy: "ခေါက်ဆွဲ",
        nameTh: "",
        note: "Less spicy",
        addOns: [{ nameEn: "Greens", nameMy: "", nameTh: "" }],
        modifiers: [],
      },
    ],
  },
});
const act = (fn) =>
  React.act(async () => {
    await fn?.();
  });
async function mountPage(state, update = async () => {}, onRefresh = async () => {}) {
  const { KitchenPage } = load("KitchenPage.tsx", {
    "./kitchenDisplay": display,
    "./kitchenSound": kitchenSound,
    "./useKitchenBoard": { useKitchenBoard: () => ({ ...state, refresh: onRefresh }) },
    "../../api/kitchenApi": { updateKitchenTicket: update },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = () => act(() => root.render(h(KitchenPage)));
  await render();
  return {
    host,
    render,
    close: async () => {
      await act(() => root.unmount());
      host.remove();
    },
  };
}
const liveState = (ticket = sample()) => ({
  board: { mode: "SCREEN", active: [ticket], recent: [] },
  available: true,
  live: true,
  lastSync: Date.now(),
});
const button = (host, text) =>
  [...host.querySelectorAll("button")].find((node) => node.textContent === text);
after(() => {
  restore();
  dom.window.close();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("a failed or outdated kitchen review cannot confirm a different switch on retry", async () => {
  const settings = {
    mode: "PRINT",
    version: 1,
    pendingPrints: 1,
    inFlightPrints: 0,
    activeTickets: 0,
  };
  let fail = false;
  const { KitchenModeCard } = load("KitchenModeCard.tsx", {
    "../../api/kitchenApi": {
      getKitchenSettings: async () => {
        if (fail) throw Error("Offline");
        return { ...settings };
      },
    },
    "../../shared/ui/ConfirmDialog": {
      ConfirmDialog: ({ open, title }) => (open ? h("div", { role: "dialog" }, title) : null),
    },
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const click = (text) => act(() => button(host, text).click());
  const dialog = () => host.querySelector('[role="dialog"]');
  try {
    await act(() => root.render(h(KitchenModeCard, { automaticKitchen: false })));
    assert.match(host.textContent, /Automatic tickets are off/);
    fail = true;
    await click("Switch to kitchen screen");
    assert.ok(host.querySelector('[role="alert"]'));
    fail = false;
    await click("Retry");
    assert.equal(dialog()?.textContent, undefined);
    // Another administrator already made the requested change during review.
    Object.assign(settings, { mode: "SCREEN", version: 2 });
    await click("Switch to kitchen screen");
    assert.equal(dialog()?.textContent, undefined);
    assert.ok(button(host, "Switch to printed tickets"));
    await click("Switch to printed tickets");
    assert.match(dialog().textContent, /Switch to printed tickets/);
  } finally {
    await act(() => root.unmount());
  }
});

test("kitchen display uses language fallbacks and safe elapsed labels", () => {
  assert.equal(
    display.kitchenName({ nameEn: "Tea", nameMy: "လက်ဖက်ရည်", nameTh: "" }, "MM"),
    "လက်ဖက်ရည်",
  );
  assert.equal(display.kitchenName({ nameEn: "Tea", nameMy: "", nameTh: "" }, "TH"), "Tea");
  assert.equal(
    display.elapsedLabel("2026-12-19T01:00:00Z", Date.parse("2026-12-19T02:05:00Z")),
    "1h 5m",
  );
  assert.equal(
    display.elapsedLabel("2026-12-19T02:00:00Z", Date.parse("2026-12-19T01:00:00Z")),
    "0 min",
  );
});

test("board renders quantities, notes, customizations and demo label; sends the reviewed ticket once", async () => {
  let resolveUpdate;
  const pending = new Promise((resolve) => {
    resolveUpdate = resolve;
  });
  const calls = [];
  let refreshes = 0;
  const page = await mountPage(
    liveState(),
    async (...args) => {
      calls.push(args);
      await pending;
    },
    async () => {
      refreshes++;
    },
  );
  try {
    assert.match(page.host.textContent, /Table 4/);
    assert.match(page.host.textContent, /2×Noodles/);
    assert.match(page.host.textContent, /No peanuts/);
    assert.match(page.host.textContent, /Less spicy/);
    assert.match(page.host.textContent, /Greens/);
    assert.match(page.host.textContent, /DEMO/);
    await act(() => {
      button(page.host, "Start preparing").click();
      button(page.host, "Start preparing").click();
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0].version, 3);
    assert.equal(calls[0][1], "PREPARING");
    assert.equal(button(page.host, "Start preparing").disabled, true);
    await act(async () => {
      resolveUpdate();
      await pending;
    });
    assert.equal(refreshes, 1);
  } finally {
    await page.close();
  }
});

test("offline and stale boards retain tickets but prevent kitchen mutations", async () => {
  let calls = 0;
  for (const patch of [{ available: false }, { lastSync: Date.now() - 20000 }]) {
    const page = await mountPage({ ...liveState(), ...patch }, async () => {
      calls++;
    });
    try {
      assert.equal(button(page.host, "Start preparing").disabled, true);
      assert.match(page.host.textContent, /actions paused/);
    } finally {
      await page.close();
    }
  }
  assert.equal(calls, 0);
});

test("cancellations have a separate alert, crossed-out items and only acknowledgement", async () => {
  const ticket = sample();
  ticket.cancellationPending = true;
  ticket.snapshot.cancelledIds = ["item-1"];
  let action;
  const page = await mountPage(liveState(ticket), async (_ticket, next) => {
    action = next;
  });
  try {
    assert.equal(page.host.querySelectorAll("article").length, 1);
    assert.match(page.host.textContent, /Cancellations to acknowledge/);
    assert.ok(page.host.querySelector(".line-through"));
    assert.equal(button(page.host, "Start preparing"), undefined);
    await act(() => button(page.host, "Acknowledge cancellation").click());
    assert.equal(action, "ACKNOWLEDGE");
  } finally {
    await page.close();
  }
});

test("paper mode explains routing and prevents acting on retained screen history", async () => {
  const state = liveState();
  state.board.mode = "PRINT";
  const page = await mountPage(state);
  try {
    assert.match(page.host.textContent, /Printed-ticket mode is active/);
    assert.equal(button(page.host, "Start preparing").disabled, true);
  } finally {
    await page.close();
  }
});

test("a rejected kitchen action refreshes from server instead of optimistically moving food", async () => {
  let refreshes = 0;
  const page = await mountPage(
    liveState(),
    async () => {
      throw Error("stale revision");
    },
    async () => {
      refreshes++;
    },
  );
  try {
    await act(() => button(page.host, "Start preparing").click());
    assert.equal(refreshes, 1);
    assert.ok(button(page.host, "Start preparing"));
  } finally {
    await page.close();
  }
});

test("reconnect reloads before enabling actions and late responses cannot overwrite a newer board", async () => {
  const listeners = new Map();
  const pending = [];
  const socket = {
    on(event, handler) {
      listeners.set(event, handler);
    },
    connect() {},
  };
  let state;
  let destroyed = false;
  const { useKitchenBoard } = load("useKitchenBoard.ts", {
    "../../api/kitchenApi": {
      getKitchenBoard: () => new Promise((resolve) => pending.push(resolve)),
    },
    "../../lib/socket": {
      createAppSocket: () => socket,
      destroyAppSocket: () => {
        destroyed = true;
        listeners.clear();
      },
    },
  });
  function Harness() {
    state = useKitchenBoard();
    return h("output", null, state.board?.mode ?? "loading");
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(() => root.render(h(Harness)));
    assert.equal(state.available, false);
    await act(() => pending.shift()({ mode: "PRINT", active: [], recent: [] }));
    assert.equal(state.available, true);
    await act(() => listeners.get("connect")());
    assert.equal(state.available, false);
    await act(() => pending.shift()({ mode: "SCREEN", active: [sample()], recent: [] }));
    assert.equal(state.available, true);
    assert.equal(state.board.mode, "SCREEN");
    let older, newer;
    await act(() => {
      older = state.refresh();
      newer = state.refresh();
    });
    const resolveOld = pending.shift(),
      resolveNew = pending.shift();
    await act(async () => {
      resolveNew({ mode: "SCREEN", active: [], recent: [sample()] });
      await newer;
    });
    await act(async () => {
      resolveOld({ mode: "PRINT", active: [], recent: [] });
      await older;
    });
    assert.equal(state.board.mode, "SCREEN");
    assert.equal(state.board.recent.length, 1);
    await act(() => window.dispatchEvent(new window.Event("offline")));
    assert.equal(state.available, false);
  } finally {
    await act(() => root.unmount());
    host.remove();
  }
  assert.equal(destroyed, true);
});

test("kitchen notifications and reprints skip retail, cancelled and suppressed work", () => {
  const { hasKitchenWork } = load("../admin/lib/kitchenRouting.ts");
  const goods = { menuItemId: "watch", sendToKitchen: false };
  const dish = { menuItemId: "dish", sendToKitchen: true };
  assert.equal(hasKitchenWork({ items: [goods] }), false);
  assert.equal(hasKitchenWork({ items: [dish, goods] }), true);
  assert.equal(hasKitchenWork({ items: [dish], automaticKitchen: false }), false);
  assert.equal(hasKitchenWork({ items: [{ ...dish, status: "CANCELLED" }, goods] }), false);
  assert.equal(hasKitchenWork({ items: [{ manualPrintToKitchen: true }] }), true);
  assert.equal(hasKitchenWork({ items: [dish], status: "CANCELLED" }), false);
});
